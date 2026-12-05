#!/usr/bin/env bash
# Owner's off-server copy of the encrypted production backups — runs on YOUR computer (owner 25.11.2026).
# Copies only the age-encrypted files, never decrypts, never deletes on the server. Each file must carry the
# age header; anything else stops the run. Optionally mirrors the folder to an external drive.
#
#   scripts/owner-backup-pull.sh                      ~/wasiyya-backups
#   scripts/owner-backup-pull.sh /media/usb/wasiyya   additionally mirror to this folder (e.g. encrypted USB drive)
#
# Server: AMANAH_PROD_HOST (default gemeinsam1-prod). Target: WASIYYA_BACKUP_DIR (default ~/wasiyya-backups).
# 30-day rule (owner T-3, 01.12.2026): with WASIYYA_RETENTION_KEY=<key-file> the copies here (and in the
# mirror) older than 30 days are removed afterwards by scripts/owner-backup-retention.sh — only after the
# newest copy was decrypted and checked complete with that key. Without it nothing is deleted locally.
set -euo pipefail

HOST="${AMANAH_PROD_HOST:-gemeinsam1-prod}"
REMOTE="${AMANAH_PROD_BACKUPS:-/opt/amanah-prod/backups/}"
TARGET="${WASIYYA_BACKUP_DIR:-$HOME/wasiyya-backups}"
MIRROR="${1:-}"

command -v rsync >/dev/null || { echo "rsync fehlt: sudo apt install rsync" >&2; exit 1; }
umask 077
mkdir -p "$TARGET"; chmod 700 "$TARGET"

# Only the regular encrypted production dumps (strict name); --ignore-existing: a file once fetched is never
# overwritten. Archives such as altbestand-*.tar.gz.age are NOT fetched until the owner decides on them (T-3, M5).
rsync -a --ignore-existing --include='amanah_amanah_[0-9]*_[0-9]*.sql.gz.age' --exclude='*' -e "ssh -o BatchMode=yes" "$HOST:$REMOTE" "$TARGET/"

# Deletion ledger copy (owner order 01.12.2026): always the newest one, overwritten on purpose. Needed after a
# complete loss of the server, so that deletions are applied again (docs: 09-TECHNIK-LOESCHUNG-BACKUP-KI.md).
# Errors are reported, not swallowed (Fable NP2-M3).
if ! rsync -a --include='amanah_ledger_latest.tar.gz.age' --exclude='*' -e "ssh -o BatchMode=yes" "$HOST:$REMOTE" "$TARGET/"; then
  echo "FAIL Kopie des Loeschprotokolls nicht abgeholt" >&2; LEDGER_PULL_FAILED=1
fi

bad=0; count=0
for f in "$TARGET"/*.age; do
  [ -e "$f" ] || continue
  count=$((count + 1))
  [ "$(head -c 21 "$f")" = "age-encryption.org/v1" ] || { echo "FAIL nicht age-verschluesselt: $(basename "$f")" >&2; bad=1; }
done
[ "$bad" = 0 ] || exit 1
( cd "$TARGET" && sha256sum ./*.age > SHA256SUMS )
newest="$(ls -1t "$TARGET"/*.age 2>/dev/null | head -1)"
echo "OK   $count verschluesselte Dateien in $TARGET, neueste: $(basename "${newest:-–}")"

if [ -n "$MIRROR" ]; then
  [ -d "$MIRROR" ] || { echo "Ziel fuer die Kopie fehlt: $MIRROR" >&2; exit 1; }
  rsync -a --ignore-existing "$TARGET/" "$MIRROR/"
  # the ledger copy is always the newest one, also on the mirror
  [ -f "$TARGET/amanah_ledger_latest.tar.gz.age" ] && cp -f "$TARGET/amanah_ledger_latest.tar.gz.age" "$MIRROR/"
  ( cd "$MIRROR" && sha256sum -c --quiet SHA256SUMS ) && echo "OK   Kopie geprueft: $MIRROR"
fi
if [ -n "${WASIYYA_RETENTION_KEY:-}" ]; then
  "$(dirname "$0")/owner-backup-retention.sh" --key "$WASIYYA_RETENTION_KEY" "$TARGET" ${MIRROR:+"$MIRROR"}
else
  echo "Hinweis: 30-Tage-Regel nicht angewendet (WASIYYA_RETENTION_KEY nicht gesetzt). Kopien ueber 30 Tage selbst entfernen:"
  echo "         scripts/owner-backup-retention.sh --key <schluesseldatei> \"$TARGET\"${MIRROR:+ \"$MIRROR\"}"
fi
echo "Hinweis: Die Dateien sind nur mit deinem privaten Schluessel lesbar. Schluessel nie im selben Ordner oder auf demselben Datentraeger aufbewahren."
[ "${LEDGER_PULL_FAILED:-0}" = 0 ] || exit 1
