#!/usr/bin/env bash
# Retention for encrypted Wasiyya backups (owner decision T-3, 01.12.2026): at most 30 days, for
# regular backups and external copies alike. No "keep the N newest whatever their age" rule.
#
#   backup-retention.sh <backup-dir> [days=30]
#
# Removes ONLY this application's own encrypted dumps of ONE database, matched by the strict name
#   amanah_<RETENTION_DB>_YYYYMMDD_HHMMSS.sql.gz.age    (regular files directly in <backup-dir>)
# Anything else (other projects, archives, .tmp files, symlinks, sub-folders) is never touched.
#
# Exact limit: the age is taken from the time stamp in the file name (written by the backup script
# in the server's local time, read back in the same time zone), not from the file's mtime. A file
# is removed once it is <days> * 24 h minus RETENTION_RESERVE_HOURS (default 24 = one daily run) old.
# The reserve keeps the promise "at most <days> days" although the job runs only once a day (Fable NP-M1):
# with 30 days nothing is older than 30 days at any moment.
#
# Deletes nothing unless BOTH hold (otherwise it stops with exit 3 and removes nothing):
#   1. a current backup exists: a matching file younger than RETENTION_FRESH_HOURS (default 26),
#      age-encrypted and of plausible size;
#   2. its restorability is proven: one of the status files in RETENTION_PROOFS (colon-separated,
#      e.g. state-owner-restore.ok of restore-probe.sh or restore-test.ok of staging-restore-test.sh;
#      both are written only after a passed restore) names exactly that current backup
#      (backup=<file name>) and is dated at or after its time stamp (date=<ISO time>).
#
# Settings (environment):
#   RETENTION_DB          database name in the file names (default amanah; [A-Za-z0-9_]+)
#   RETENTION_PROOFS      restore proof files, colon-separated (no default: without proof nothing goes)
#   RETENTION_FRESH_HOURS current-backup window in hours (default 26)
#   RETENTION_DRY_RUN=1   only report what would be removed
#   RETENTION_RESERVE_HOURS  reserve before the limit (default 24, one run interval; 0..47 and below <days>*24)
#   RETENTION_TZ          time zone of the time stamps (default: this machine's; set it where the files
#                         were written elsewhere, e.g. Europe/Berlin for the server's files)
#   RETENTION_NOW         "now" in epoch seconds (tests only)
# The restore-proven current backup is never removed, whatever <days> says (Fable M1).
# A matching name whose time stamp is no valid local time (e.g. inside the daylight-saving gap) is kept and
# reported as a warning (Fable N5).
# Output: file names and counts only. Exit 0 done, 2 bad input, 3 stopped without deleting.
set -euo pipefail

DIR="${1:-}"; DAYS="${2:-30}"
[[ $# -le 2 ]] || { echo "retention: too many arguments (the keep-newest rule was removed, T-3)" >&2; exit 2; }
[[ -n "$DIR" && -d "$DIR" && ! -L "$DIR" ]] || { echo "retention: directory missing" >&2; exit 2; }
[[ "$DAYS" =~ ^[0-9]+$ && "$DAYS" -ge 1 && "$DAYS" -le 30 ]] || { echo "retention: days must be a number from 1 to 30" >&2; exit 2; }
DB="${RETENTION_DB:-amanah}"
[[ "$DB" =~ ^[A-Za-z0-9_]+$ ]] || { echo "retention: RETENTION_DB invalid" >&2; exit 2; }
FRESH_HOURS="${RETENTION_FRESH_HOURS:-26}"
[[ "$FRESH_HOURS" =~ ^[0-9]+$ && "$FRESH_HOURS" -ge 1 && "$FRESH_HOURS" -le 48 ]] || { echo "retention: RETENTION_FRESH_HOURS must be 1..48" >&2; exit 2; }
if [[ -n "${RETENTION_TZ:-}" ]]; then
  # An unknown zone name would silently be read as UTC (Fable N5): refused instead.
  [[ "$RETENTION_TZ" =~ ^[A-Za-z0-9_+/-]+$ && "$RETENTION_TZ" != *..* && -f "/usr/share/zoneinfo/$RETENTION_TZ" ]] \
    || { echo "retention: RETENTION_TZ is no known time zone" >&2; exit 2; }
  export TZ="$RETENTION_TZ"
fi
RESERVE_HOURS="${RETENTION_RESERVE_HOURS:-24}"
[[ "$RESERVE_HOURS" =~ ^[0-9]+$ && "$RESERVE_HOURS" -le 47 && "$RESERVE_HOURS" -lt $(( DAYS * 24 )) ]] \
  || { echo "retention: RETENTION_RESERVE_HOURS must be 0..47 and below days*24" >&2; exit 2; }
NOW="${RETENTION_NOW:-$(date +%s)}"
[[ "$NOW" =~ ^[0-9]+$ ]] || { echo "retention: RETENTION_NOW invalid" >&2; exit 2; }
LIMIT=$(( DAYS * 86400 - ${RETENTION_RESERVE_HOURS:-24} * 3600 ))
FRESH=$(( FRESH_HOURS * 3600 ))
NAME_RE="^amanah_${DB}_([0-9]{8})_([0-9]{6})\\.sql\\.gz\\.age\$"
DRY="${RETENTION_DRY_RUN:-0}"

stop() { echo "retention: STOPPED, nothing removed: $*" >&2; exit 3; }

# Epoch seconds of a backup name, or empty when the name does not match or the time is invalid.
stamp_of() {
  local n="$1" d t
  [[ "$n" =~ $NAME_RE ]] || return 0
  d="${BASH_REMATCH[1]}"; t="${BASH_REMATCH[2]}"
  date -d "${d:0:4}-${d:4:2}-${d:6:2} ${t:0:2}:${t:2:2}:${t:4:2}" +%s 2>/dev/null || true
}

# Own files only: regular files (no symlinks) directly in DIR with the strict name.
names=()
while IFS= read -r -d '' f; do
  n="$(basename "$f")"
  if [[ "$n" =~ $NAME_RE ]]; then names+=("$n"); fi
done < <(find "$DIR" -mindepth 1 -maxdepth 1 -type f -print0)

# 1. Current backup(s): younger than the window, not in the future, encrypted, plausible size.
fresh=()
for n in "${names[@]}"; do
  ts="$(stamp_of "$n")"; [[ -n "$ts" ]] || continue
  age=$(( NOW - ts ))
  (( age >= 0 && age < FRESH )) || continue
  [[ "$(head -c 21 "$DIR/$n")" == "age-encryption.org/v1" ]] || continue
  [[ "$(stat -c %s "$DIR/$n")" -gt 300 ]] || continue
  fresh+=("$n")
done
(( ${#fresh[@]} > 0 )) || stop "no current backup younger than ${FRESH_HOURS} h"

# 2. Restore proof naming one of those current backups, dated at or after its time stamp.
proven=""
IFS=':' read -r -a proofs <<< "${RETENTION_PROOFS:-}"
for p in "${proofs[@]}"; do
  [[ -n "$p" && -f "$p" ]] || continue
  pb="$(grep -m1 '^backup=' "$p" | cut -d= -f2- || true)"
  pd="$(grep -m1 '^date=' "$p" | cut -d= -f2- || true)"
  [[ -n "$pb" && -n "$pd" ]] || continue
  pts="$(date -d "$pd" +%s 2>/dev/null || true)"; [[ -n "$pts" ]] || continue
  for n in "${fresh[@]}"; do
    [[ "$pb" == "$n" ]] || continue
    if (( pts >= $(stamp_of "$n") && pts <= NOW )); then proven="$n"; fi
  done
done
[[ -n "$proven" ]] || stop "restorability of the current backup is not proven (RETENTION_PROOFS)"
echo "retention: current backup ${proven} restore-proven"

removed=0; kept=0
for n in "${names[@]}"; do
  ts="$(stamp_of "$n")"
  if [[ -z "$ts" ]]; then
    echo "retention: WARNING kept ${n}: time stamp is no valid local time" >&2
    kept=$((kept + 1)); continue
  fi
  # Never the backup whose restore is proven, even with a short <days> (Fable M1).
  if [[ "$n" == "$proven" ]] || (( NOW - ts < LIMIT )); then kept=$((kept + 1)); continue; fi
  if [[ "$DRY" == 1 ]]; then
    echo "retention: would remove ${n}"
  else
    rm -f -- "${DIR:?}/$n"
    echo "retention: removed ${n}"
  fi
  removed=$((removed + 1))
done
verb="removed"; [[ "$DRY" == 1 ]] && verb="would remove"
echo "retention: ${DAYS} days, db ${DB}, kept ${kept}, ${verb} ${removed}"
