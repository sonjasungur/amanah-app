#!/usr/bin/env bash
# 30-day rule for the owner's OFF-SERVER copies of the encrypted production backups (owner decision
# T-3, 01.12.2026) — runs on YOUR computer, never on the server. Same rule as on the server
# (deploy/production/backup-retention.sh, which this script calls):
#   - only files named amanah_amanah_YYYYMMDD_HHMMSS.sql.gz.age directly in the folder; nothing else
#     (other projects, archives, keys, SHA256SUMS) is ever touched;
#   - exact limit from the time stamp in the file name, at most 30 days;
#   - deletes only when a current copy (< 26 h, i.e. fetched right before with owner-backup-pull.sh)
#     exists AND it is proven readable: it is decrypted HERE with your key, decompressed completely and
#     must end with pg_dump's end marker. Nothing of the content is shown or written to disk.
#     Without key or with a failing check nothing is deleted.
#
#   scripts/owner-backup-retention.sh --key <key-file|--paste> [folder ...]
#       default folder: WASIYYA_BACKUP_DIR or ~/wasiyya-backups; further folders e.g. the USB mirror
#   RETENTION_DRY_RUN=1 shows only what would be removed. BACKUP_RETENTION_DAYS (1..30, default 30).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RETENTION="$ROOT/deploy/production/backup-retention.sh"
DB="${RETENTION_DB:-amanah}"
DAYS="${BACKUP_RETENTION_DAYS:-30}"
FRESH_HOURS="${RETENTION_FRESH_HOURS:-26}"
# The file names carry the SERVER's local time; read them in that zone, not in this computer's (Fable N5).
export TZ="${WASIYYA_SERVER_TZ:-Europe/Berlin}"

[[ "${1:-}" == "--key" && -n "${2:-}" ]] || { sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
KEY="$2"; shift 2
DIRS=("$@"); [[ ${#DIRS[@]} -gt 0 ]] || DIRS=("${WASIYYA_BACKUP_DIR:-$HOME/wasiyya-backups}")
AGE="${AGE_BIN:-age}"
command -v "$AGE" >/dev/null 2>&1 || { echo "'age' fehlt: sudo apt install age" >&2; exit 1; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/wasiyya-retention.XXXXXX")"
cleanup() { if [[ -f "$WORK/key" ]]; then shred -u "$WORK/key" 2>/dev/null || rm -f "$WORK/key"; fi; rm -rf "$WORK"; }
trap cleanup EXIT
if [[ "$KEY" == "--paste" ]]; then
  umask 077
  read -rs -p "Zeile AGE-SECRET-KEY-… einfuegen (unsichtbar), dann Enter: " line; echo
  [[ "$line" =~ ^AGE-SECRET-KEY-1[0-9A-Z]+$ ]] || { echo "Das sieht nicht nach einem privaten age-Schluessel aus." >&2; exit 1; }
  printf '%s\n' "$line" > "$WORK/key"; unset line
  KEY="$WORK/key"
fi
[[ -f "$KEY" ]] || { echo "Keine Schluesseldatei: $KEY" >&2; exit 1; }

rc=0
for dir in "${DIRS[@]}"; do
  [[ -d "$dir" ]] || { echo "Ordner fehlt: $dir" >&2; rc=1; continue; }
  now="${RETENTION_NOW:-$(date +%s)}"
  # Newest current copy by the time stamp in its name.
  newest=""; newest_ts=0
  while IFS= read -r -d '' f; do
    n="$(basename "$f")"
    [[ "$n" =~ ^amanah_${DB}_([0-9]{8})_([0-9]{6})\.sql\.gz\.age$ ]] || continue
    d="${BASH_REMATCH[1]}"; t="${BASH_REMATCH[2]}"
    ts="$(date -d "${d:0:4}-${d:4:2}-${d:6:2} ${t:0:2}:${t:2:2}:${t:4:2}" +%s 2>/dev/null || echo 0)"
    if (( ts > newest_ts && now - ts >= 0 && now - ts < FRESH_HOURS * 3600 )); then newest="$n"; newest_ts="$ts"; fi
  done < <(find "$dir" -mindepth 1 -maxdepth 1 -type f -print0)
  proof="$WORK/proof-$(printf '%s' "$dir" | sha256sum | cut -c1-12)"
  if [[ -n "$newest" ]] && "$AGE" -d -i "$KEY" < "$dir/$newest" 2>/dev/null | gunzip -c 2>/dev/null | tail -c 400 | grep -q -- '-- PostgreSQL database dump complete'; then
    printf 'date=%s\nbackup=%s\n' "$(date -d "@$now" -Iseconds)" "$newest" > "$proof"
    echo "OK   $newest entschluesselt und vollstaendig (Inhalt nicht angezeigt)"
  else
    echo "STOP $dir: keine aktuelle, pruefbar lesbare Kopie (< ${FRESH_HOURS} h) – nichts geloescht" >&2
    rc=3; continue
  fi
  set +e
  RETENTION_DB="$DB" RETENTION_PROOFS="$proof" RETENTION_FRESH_HOURS="$FRESH_HOURS" RETENTION_NOW="$now" RETENTION_TZ="$TZ" \
    "$RETENTION" "$dir" "$DAYS"
  r=$?
  set -e
  [[ "$r" -eq 0 ]] || rc="$r"
  # Checksums must match what is left; never touches any other file.
  if [[ "$r" -eq 0 && "${RETENTION_DRY_RUN:-0}" != 1 ]] && compgen -G "$dir/*.age" >/dev/null; then
    ( cd "$dir" && sha256sum ./*.age > SHA256SUMS )
  fi
done
exit "$rc"
