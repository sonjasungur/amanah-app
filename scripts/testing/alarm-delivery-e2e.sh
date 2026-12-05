#!/usr/bin/env bash
# End-to-end test of the production alarm path (owner order 01.12.2026, NP-H1), entirely local:
#   check-retention.sh (backup older than 30 days, retention stopped)  ->  prod-check.sh (cron job)
#   ->  bin/staging-alert.sh  ->  bin/staging-alert-mail.py  ->  SMTP with STARTTLS and login
#   ->  a throw-away SMTP server in its own container (python:3.12-bookworm running fake_smtp_server.py).
# The SMTP values come from a synthetic .env.production exactly as on the server (ALERT_SMTP_FROM_APP_ENV=true).
# Removes only its own container. Wrap it on the shared machine:
#   msc-resource run --project amanah-app --type backend-test --wait 3600 -- scripts/testing/alarm-delivery-e2e.sh
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/amanah-alarm-e2e.XXXXXX")"
NAME="amanah-alarm-smtp-$$"
APPC="amanah-alarm-app-$$"
cleanup() { docker rm -f "$NAME" "$APPC" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
pass() { echo "OK   $*"; }
fail() { echo "FAIL $*"; exit 1; }

# 1. throw-away SMTP server (STARTTLS, expects login), host loopback only
mkdir -p "$WORK/smtp" "$WORK/base/bin" "$WORK/base/backups" "$WORK/stub"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 \
  -keyout "$WORK/smtp/k.pem" -out "$WORK/smtp/c.pem" >/dev/null 2>&1
chmod 644 "$WORK/smtp/k.pem"; chmod 777 "$WORK/smtp"
PW="synthetic-smtp-password-for-the-test"
docker run -d --rm --name "$NAME" --network host --memory 128m \
  -v "$ROOT/scripts/testing:/t:ro" -v "$WORK/smtp:/smtp" python:3.12-bookworm \
  sh -c "python3 -I /t/fake_smtp_server.py --out /smtp/sessions.jsonl --cert /smtp/c.pem --key /smtp/k.pem --behavior ok --expect-pass '$PW' > /smtp/port" >/dev/null
for _ in $(seq 1 50); do [ -s "$WORK/smtp/port" ] && break; sleep 0.2; done
PORT="$(head -1 "$WORK/smtp/port" | tr -dc 0-9)"
[ -n "$PORT" ] || fail "SMTP container did not start"
pass "SMTP container $NAME on 127.0.0.1:$PORT"

# 2. a server layout like /opt/amanah-prod with the real scripts
B="$WORK/base"
cp "$ROOT/deploy/production/prod-check.sh" "$ROOT/deploy/production/check-retention.sh" "$B/"
cp "$ROOT/scripts/staging-alert.sh" "$ROOT/scripts/staging-alert-mail.py" "$B/bin/"
printf '#!/usr/bin/env bash\necho "OK    Image (stand-in for verify-production-image.sh)"\n' > "$B/verify-production-image.sh"
chmod +x "$B"/*.sh "$B/bin/staging-alert.sh"
old="$(date -d '35 days ago' +%Y%m%d)_031501"
head -c 400 /dev/zero | { printf 'age-encryption.org/v1\n'; cat; } > "$B/backups/amanah_amanah_${old}.sql.gz.age"
printf 'date=%s\nexit=3\n' "$(date -Iseconds)" > "$B/state-retention.last"
cat > "$B/.env.production" <<ENV
AMANAH_SMTP_HOST=127.0.0.1
AMANAH_SMTP_PORT=$PORT
AMANAH_SMTP_USER=monitoring-login
AMANAH_SMTP_PASSWORD=$PW
AMANAH_MAIL_FROM=monitoring@ops.invalid
ENV
cat > "$B/alert.env" <<ENV
ALERT_EXTERNAL=true
ALERT_MAIL=true
ALERT_SMTP_FROM_APP_ENV=true
ALERT_MAIL_TO=owner@ops.invalid
ALERT_SMTP_CAFILE=$WORK/smtp/c.pem
ALERT_SMTP_TIMEOUT=10
ENV
# A stand-in application container (real docker) that logged a deletion-ledger ALARM, as the app does when it refuses
# to start or finds reappeared data: prod-check.sh must read it with `docker logs` and raise the alarm.
docker run -d --name "$APPC" --network none --memory 32m alpine:3 \
  sh -c 'echo "[deletion-ledger] ALARM start refused: ledger_stale"; sleep 120' >/dev/null
for _ in $(seq 1 20); do docker logs "$APPC" 2>&1 | grep -q ALARM && break; sleep 0.2; done
# `docker exec amanah-app …` (key reference) finds no such container on this machine: skipped by prod-check.sh

# 3. the cron job
set +e
APP_CONTAINER="$APPC" BASE="$B" ALERTS="$WORK/alerts.log" LOG="$WORK/check.log" ALERT_STATE_DIR="$WORK/state" \
  bash "$B/prod-check.sh" > "$WORK/run.out" 2>&1
rc=$?
set -e
[ "$rc" -eq 1 ] && pass "prod-check.sh exit 1 (FAIL found)" || fail "prod-check.sh exit $rc"
grep -q "FAIL  Aufbewahrung gestoppt" "$WORK/check.log" && pass "check-retention: retention stopped reported" || fail "no retention FAIL"
grep -q "FAIL  1 Sicherung(en) 30 Tage oder aelter" "$WORK/check.log" && pass "check-retention: backup older than 30 days reported" || fail "no age FAIL"
grep -q "FAIL  Loeschprotokoll: 1 ALARM" "$WORK/check.log" && pass "prod-check: deletion-ledger ALARM read from the container log (real docker)" || fail "no ledger ALARM"
grep -q "ALARM amanah-prod" "$WORK/alerts.log" && pass "local alarm log written" || fail "no local alarm"
grep -q "DELIVERY" "$WORK/alerts.log" && fail "delivery problem: $(grep DELIVERY "$WORK/alerts.log" | tail -1 | cut -c1-200)"

# 4. what the SMTP server received
for _ in $(seq 1 50); do [ -s "$WORK/smtp/sessions.jsonl" ] && break; sleep 0.2; done
[ -s "$WORK/smtp/sessions.jsonl" ] || fail "no SMTP session"
python3 -I - "$WORK/smtp/sessions.jsonl" "$PW" <<'PY'
import json, sys
s = [json.loads(l) for l in open(sys.argv[1]) if l.strip()][-1]
data = s.get("data") or ""
checks = {
    "STARTTLS used": s["tls"] is True,
    "login with the app SMTP account": s["auth_user"] == "monitoring-login" and s["auth_pass_ok"] is True,
    "sender from .env.production": s["mail_from"] == "monitoring@ops.invalid",
    "recipient from alert.env": s["rcpt"] == ["owner@ops.invalid"],
    "subject: ALARM production prod-check": "[Monitoring] ALARM: production / prod-check" in data,
    "body: retention stopped": "Aufbewahrung gestoppt" in data,
    "body: backup older than 30 days": "30 Tage oder aelter" in data,
    "body: deletion-ledger ALARM": "Loeschprotokoll" in data,
    "no password in the mail": sys.argv[2] not in data,
}
for name, ok in checks.items():
    print(("OK   " if ok else "FAIL ") + "mail: " + name)
sys.exit(0 if all(checks.values()) else 1)
PY
pass "alarm delivered end to end"
