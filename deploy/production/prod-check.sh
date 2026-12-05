#!/usr/bin/env bash
# Cron job: runs the read-only check and notes changes of state. Never repairs, restarts or deploys.
# Alarms stay on this server (/var/log/amanah-prod-alerts.log). They leave it only with ALERT_EXTERNAL=true in
# alert.env, which needs the owner's approved channel (docs/strategy/45 §3).
set -u
BASE="${BASE:-/opt/amanah-prod}"
STATE="$BASE/state-check"
ALERTS="${ALERTS:-/var/log/amanah-prod-alerts.log}"
LOG="${LOG:-/var/log/amanah-prod-check.log}"
out="$("$BASE/verify-production-image.sh" 2>&1)"; rc=$?
# Images since the key reference carry its check. No key material in the output.
if docker exec amanah-app test -f scripts/key-reference.mjs </dev/null 2>/dev/null; then
  keys="$(docker exec amanah-app node scripts/key-reference.mjs check </dev/null 2>&1 | grep -v -E 'MODULE_TYPELESS|Reparsing|To eliminate|trace-warnings')" && out="$out
OK    Schluesselreferenz" || { out="$out
FAIL  Schluesselreferenz: $keys"; rc=1; }
fi
# Deletion ledger (owner order 01.12.2026): any ALARM of the app (reappeared deleted data, failed check,
# refused start) in the last 24 hours raises the alarm here.
APP_CONTAINER="${APP_CONTAINER:-amanah-app}"
if docker ps -a --format '{{.Names}}' </dev/null 2>/dev/null | grep -qx "$APP_CONTAINER"; then
  alarms="$(docker logs --since 24h "$APP_CONTAINER" </dev/null 2>&1 | grep -c '\[deletion-ledger\] ALARM')"
  if [ "${alarms:-0}" -gt 0 ]; then out="$out
FAIL  Loeschprotokoll: $alarms ALARM-Meldung(en) in 24 h (docker logs $APP_CONTAINER)"; rc=1; fi
fi
# T-3 (Fable H2): a stopped retention or a backup of 30 days or more raises the alarm.
if [ -x "$BASE/check-retention.sh" ]; then
  ret="$(BASE="$BASE" "$BASE/check-retention.sh" 2>&1)" || rc=1
  out="$out
$ret"
else
  out="$out
FAIL  Aufbewahrungspruefung fehlt ($BASE/check-retention.sh)"; rc=1
fi
{ date -Iseconds; printf '%s\n' "$out"; } >> "$LOG"
previous="$(cat "$STATE" 2>/dev/null || echo 0)"
if [ "$rc" -ne 0 ] && { [ "$previous" = 0 ] || [ "$(printf '%s' "$out" | grep -c FAIL)" != "$(cat "$STATE.count" 2>/dev/null)" ]; }; then
  echo "$(date '+%F %T') ALARM amanah-prod $(printf '%s' "$out" | grep FAIL | tr '\n' ';')" >> "$ALERTS"
fi
if [ "$rc" -eq 0 ] && [ "$previous" != 0 ]; then echo "$(date '+%F %T') OK amanah-prod wieder in Ordnung" >> "$ALERTS"; fi
if [ -f "$BASE/alert.env" ] && grep -qx 'ALERT_EXTERNAL=true' "$BASE/alert.env"; then
  # Mail over the SMTP account the application already uses (owner order 01.12.2026, NP-H1): with
  # ALERT_SMTP_FROM_APP_ENV=true the four SMTP values and the sender are taken from .env.production. Only these
  # keys are read; nothing is printed. ALERT_MAIL_TO (the owner's address) stays in alert.env.
  if grep -qx 'ALERT_SMTP_FROM_APP_ENV=true' "$BASE/alert.env" && [ -f "$BASE/.env.production" ]; then
    app() { grep -m1 "^$1=" "$BASE/.env.production" | cut -d= -f2- | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//'; }
    ALERT_SMTP_HOST="$(app AMANAH_SMTP_HOST)"; ALERT_SMTP_HOST="${ALERT_SMTP_HOST:-smtp.zoho.eu}"
    ALERT_SMTP_PORT="$(app AMANAH_SMTP_PORT)"; ALERT_SMTP_PORT="${ALERT_SMTP_PORT:-587}"
    ALERT_SMTP_USER="$(app AMANAH_SMTP_USER)"
    ALERT_SMTP_PASSWORD="$(app AMANAH_SMTP_PASSWORD)"
    ALERT_MAIL_FROM="$(app AMANAH_MAIL_FROM)"
    export ALERT_SMTP_HOST ALERT_SMTP_PORT ALERT_SMTP_USER ALERT_SMTP_PASSWORD ALERT_MAIL_FROM
    export ALERT_ENV="${ALERT_ENV:-production}"
  fi
  printf '%s\n' "$out" > "$STATE.last"
  ALERT_CONFIG="$BASE/alert.env" ALERT_LABEL=amanah-prod ALERT_STATE_DIR="${ALERT_STATE_DIR:-/var/lib/amanah-prod-alerts}" ALERT_LOG="$ALERTS" \
    "$BASE/bin/staging-alert.sh" prod-check "$rc" "$STATE.last"
fi
printf '%s' "$rc" > "$STATE"; printf '%s' "$out" | grep -c FAIL > "$STATE.count"
exit "$rc"
