#!/usr/bin/env bash
# Encrypted production backup. Runs on the server from /opt/amanah-prod (see docs/strategy/45).
# Encrypts to public age recipients only; the private key is never on this server. Refuses to
# write anything unencrypted. A failure leaves no file and exits non-zero. After a successful backup
# only, backup-retention.sh removes own dumps older than BACKUP_RETENTION_DAYS (default and maximum
# 30, owner decision T-3 01.12.2026) — only when a current backup exists whose restore is proven by
# state-owner-restore.ok / state-restore-test.ok; otherwise it removes nothing and this is recorded
# in state-retention.last (checked by check-backup-cron.sh).
set -euo pipefail

BASE=/opt/amanah-prod
BACKUP_DIR="${BACKUP_DIR:-$BASE/backups}"
CONTAINER=amanah-postgres
AGE="$BASE/bin/age"

# Public recipients only; a test may set them for a single run.
if [[ -z "${BACKUP_AGE_RECIPIENTS:-}" ]]; then
  # shellcheck disable=SC1091
  source "$BASE/backup.env"
fi
[[ -n "${BACKUP_AGE_RECIPIENTS:-}" ]] || { echo "No backup recipient configured." >&2; exit 1; }

# Only these two values are read from the env file; the rest stays untouched.
POSTGRES_USER="$(grep -m1 '^POSTGRES_USER=' "$BASE/.env.production" | cut -d= -f2-)"
POSTGRES_DB="$(grep -m1 '^POSTGRES_DB=' "$BASE/.env.production" | cut -d= -f2-)"
POSTGRES_USER="${POSTGRES_USER:-amanah}"; POSTGRES_DB="${POSTGRES_DB:-amanah}"

umask 077
mkdir -p "$BACKUP_DIR"
OUT="$BACKUP_DIR/amanah_${POSTGRES_DB}_$(date +%Y%m%d_%H%M%S).sql.gz.age"
TMP="$OUT.tmp"
trap 'rm -f "$TMP"' EXIT

ARGS=(); for r in $BACKUP_AGE_RECIPIENTS; do ARGS+=(-r "$r"); done
docker exec "$CONTAINER" pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-acl | gzip | "$AGE" "${ARGS[@]}" > "$TMP"

[[ "$(head -c 21 "$TMP")" == "age-encryption.org/v1" ]] || { echo "Output is not age encrypted." >&2; exit 1; }
[[ "$(stat -c %s "$TMP")" -gt 300 ]] || { echo "Backup is implausibly small." >&2; exit 1; }
mv "$TMP" "$OUT"
trap - EXIT
if [[ "$BACKUP_DIR" == "$BASE/backups" ]]; then
  printf 'date=%s\nbackup=%s\nbytes=%s\n' "$(date -Iseconds)" "$(basename "$OUT")" "$(stat -c %s "$OUT")" > "$BASE/state-backup.ok"
fi
echo "Encrypted backup complete: $(basename "$OUT") ($(du -h "$OUT" | cut -f1))"
# Deletion ledger (owner order 01.12.2026): copied separately from the database, never into the dump. Only the
# newest copy is kept (it holds keyed pseudonyms, times and kinds only); the owner pulls it off the server.
# The copy is taken consistently and VERIFIED inside the app container before it is encrypted (Fable NP2-M3):
# head and watermark first, then the ledger, then `deletion-ledger.mjs verify` on the copy; up to 3 attempts.
# A failed copy never stops the backup or the retention below.
LEDGER_COPY_SH='set -e; D=$(mktemp -d); trap "rm -rf $D" EXIT
for i in 1 2 3; do
  rm -rf "$D"/l "$D"/h "$D"/m; mkdir -p "$D"/l "$D"/h "$D"/m
  cp -p /var/lib/amanah/ledger-head/head.json "$D"/h/
  [ -f /var/lib/amanah/ledger-mark/watermark.json ] && cp -p /var/lib/amanah/ledger-mark/watermark.json "$D"/m/
  cp -p /var/lib/amanah/ledger/deletions.jsonl "$D"/l/
  if AMANAH_DELETION_LEDGER_DIR="$D"/l AMANAH_DELETION_LEDGER_HEAD="$D"/h/head.json AMANAH_DELETION_LEDGER_WATERMARK="$D"/m/watermark.json \
     node scripts/deletion-ledger.mjs verify >/dev/null 2>&1; then tar -C "$D" -czf - l h m; exit 0; fi
  sleep 1
done
exit 3'
if docker exec amanah-app test -f /var/lib/amanah/ledger/deletions.jsonl </dev/null 2>/dev/null; then
  LOUT="$BACKUP_DIR/amanah_ledger_latest.tar.gz.age"
  if docker exec amanah-app sh -c "$LEDGER_COPY_SH" </dev/null | "$AGE" "${ARGS[@]}" > "$LOUT.tmp" \
     && [[ "$(head -c 21 "$LOUT.tmp")" == "age-encryption.org/v1" ]] && [[ "$(stat -c %s "$LOUT.tmp")" -gt 200 ]]; then
    [[ -f "$LOUT" ]] && mv -f "$LOUT" "$BACKUP_DIR/amanah_ledger_previous.tar.gz.age"
    mv "$LOUT.tmp" "$LOUT"
    echo "Ledger copy complete and verified: $(basename "$LOUT")"
    [[ "$BACKUP_DIR" == "$BASE/backups" ]] && printf 'date=%s\nresult=ok\n' "$(date -Iseconds)" > "$BASE/state-ledger-copy.last"
  else
    rm -f "$LOUT.tmp"
    echo "WARN ledger copy failed or not verifiable, previous copy kept" >&2
    [[ "$BACKUP_DIR" == "$BASE/backups" ]] && printf 'date=%s\nresult=failed\n' "$(date -Iseconds)" > "$BASE/state-ledger-copy.last"
  fi
fi
RETENTION="$(dirname "$0")/backup-retention.sh"
rc=127
if [[ -x "$RETENTION" ]]; then
  set +e
  RETENTION_DB="$POSTGRES_DB" RETENTION_PROOFS="${RETENTION_PROOFS:-$BASE/state-owner-restore.ok:$BASE/state-restore-test.ok}" \
    "$RETENTION" "$BACKUP_DIR" "${BACKUP_RETENTION_DAYS:-30}"
  rc=$?
  set -e
else
  echo "Retention script missing, nothing removed: $RETENTION" >&2
fi
if [[ "$BACKUP_DIR" == "$BASE/backups" ]]; then
  printf 'date=%s\nexit=%s\n' "$(date -Iseconds)" "$rc" > "$BASE/state-retention.last"
fi
# The backup itself succeeded; a stopped retention is reported, not hidden.
[[ "$rc" -eq 0 ]] || echo "WARN retention not completed (exit $rc): backups older than ${BACKUP_RETENTION_DAYS:-30} days may remain" >&2
