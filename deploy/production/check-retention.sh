#!/usr/bin/env bash
# Read-only: is the 30-day backup retention kept (owner decision T-3)? Used by prod-check.sh (cron, alarm)
# and check-backup-cron.sh. Prints OK/FAIL/INFO lines without contents. Exit 0 fine, 1 FAIL.
#   FAIL when the last retention run did not complete (e.g. stopped for lack of a restore proof, exit 3),
#   FAIL when any own backup (amanah_<db>_YYYYMMDD_HHMMSS.sql.gz.age) is <days> or more old by its name.
set -u
BASE="${BASE:-/opt/amanah-prod}"
DIR="${BACKUP_DIR:-$BASE/backups}"
DAYS="${BACKUP_RETENTION_DAYS:-30}"
DB="${RETENTION_DB:-amanah}"
NOW="${RETENTION_NOW:-$(date +%s)}"
[[ "$DB" =~ ^[A-Za-z0-9_]+$ && "$DAYS" =~ ^[0-9]+$ ]] || { echo "FAIL Aufbewahrung: Einstellung ungueltig"; exit 1; }
rc=0
state="$BASE/state-retention.last"
if [[ -f "$state" ]]; then
  rex="$(grep -m1 '^exit=' "$state" | cut -d= -f2)"; rdate="$(grep -m1 '^date=' "$state" | cut -d= -f2)"
  if [[ "$rex" == 0 ]]; then
    echo "OK    Aufbewahrung zuletzt abgeschlossen: $rdate"
  elif [[ "$rex" == 3 ]]; then
    echo "FAIL  Aufbewahrung gestoppt ($rdate): kein Wiederherstellungsnachweis fuer die aktuelle Sicherung, nichts geloescht"; rc=1
  else
    echo "FAIL  Aufbewahrung nicht abgeschlossen (exit $rex, $rdate)"; rc=1
  fi
else
  echo "INFO  noch kein Aufbewahrungslauf mit Status (state-retention.last fehlt)"
fi
# A missing or unreadable folder is no "OK" (Fable NP-N1).
if [[ ! -d "$DIR" || ! -r "$DIR" || ! -x "$DIR" ]]; then
  echo "FAIL  Backup-Ordner fehlt oder ist nicht lesbar: $DIR"
  exit 1
fi
old=0; oldest=""; invalid=0
while IFS= read -r -d '' f; do
  n="$(basename "$f")"
  [[ "$n" =~ ^amanah_${DB}_([0-9]{8})_([0-9]{6})\.sql\.gz\.age$ ]] || continue
  d="${BASH_REMATCH[1]}"; t="${BASH_REMATCH[2]}"
  if ! ts="$(date -d "${d:0:4}-${d:4:2}-${d:6:2} ${t:0:2}:${t:2:2}:${t:4:2}" +%s 2>/dev/null)"; then
    invalid=$((invalid + 1)); continue
  fi
  if (( NOW - ts >= DAYS * 86400 )); then
    old=$((old + 1)); if [[ -z "$oldest" || "$n" < "$oldest" ]]; then oldest="$n"; fi
  fi
done < <(find "$DIR" -mindepth 1 -maxdepth 1 -type f -print0 2>/dev/null)
if (( invalid > 0 )); then
  echo "FAIL  $invalid Sicherung(en) mit ungueltigem Zeitstempel im Namen (werden nie geloescht)"; rc=1
fi
if (( old > 0 )); then
  echo "FAIL  $old Sicherung(en) ${DAYS} Tage oder aelter (aelteste: $oldest)"; rc=1
else
  echo "OK    keine Sicherung ${DAYS} Tage oder aelter"
fi
# Deletion-ledger copy (only once the ledger is on): FAIL if the last copy failed (Fable NP2-M3).
if [[ -f "$BASE/state-ledger-copy.last" ]] && ! grep -qx 'result=ok' "$BASE/state-ledger-copy.last"; then
  echo "FAIL  Kopie des Loeschprotokolls fehlgeschlagen ($(grep -m1 '^date=' "$BASE/state-ledger-copy.last" | cut -d= -f2))"; rc=1
fi
exit "$rc"
