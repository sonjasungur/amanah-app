#!/usr/bin/env bash
# Daily job on the OWNER'S computer (Fable NP2-M3, NP2-M4): pulls the encrypted backups and the deletion-ledger copy,
# applies the 30-day rule, and is at the same time the external sign of life ("dead man's switch"): if the newest
# backup or ledger copy is older than 26 hours, the server or its cron has stopped — the owner is told, even when the
# server itself can no longer send any alarm.
#
#   WASIYYA_RETENTION_KEY=~/amanah-keys/amanah-production-backup.key scripts/owner-backup-daily.sh [/media/usb/wasiyya]
#
# Schedule (example, user crontab):  30 9 * * *  WASIYYA_RETENTION_KEY=… /path/to/repo/scripts/owner-backup-daily.sh
# or a systemd user timer (OnCalendar=*-*-* 09:30, Persistent=true). Notification: notify-send if available, and
# the exit code (cron mails it to the local user when MAILTO is set).
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET="${WASIYYA_BACKUP_DIR:-$HOME/wasiyya-backups}"
MAX_AGE_MIN="${WASIYYA_MAX_AGE_MINUTES:-1560}" # 26 h
problems=()
"$HERE/owner-backup-pull.sh" "$@" || problems+=("Abruf fehlgeschlagen")
newest="$(find "$TARGET" -maxdepth 1 -type f -name 'amanah_amanah_*.sql.gz.age' -mmin -"$MAX_AGE_MIN" | head -1)"
[ -n "$newest" ] || problems+=("kein Backup juenger als 26 h: Server oder Cron steht")
if [ -f "$TARGET/amanah_ledger_latest.tar.gz.age" ]; then
  [ -n "$(find "$TARGET/amanah_ledger_latest.tar.gz.age" -mmin -"$MAX_AGE_MIN")" ] || problems+=("Kopie des Loeschprotokolls aelter als 26 h")
fi
if [ ${#problems[@]} -gt 0 ]; then
  msg="Wasiyya-Sicherung: ${problems[*]}"
  echo "ALARM $msg" >&2
  command -v notify-send >/dev/null 2>&1 && notify-send -u critical "Wasiyya" "$msg"
  exit 1
fi
echo "OK   Sicherungen aktuell ($(basename "$newest"))"
