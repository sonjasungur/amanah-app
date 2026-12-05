#!/usr/bin/env bash
# Production-near restore proof for the deletion ledger (owner order 01.12.2026, Fable NP2-H4):
# release image, the real deploy/production/docker-compose.release.yml (plus a probe override with own names),
# real Docker volumes, the operator scripts ledger-ops.sh and restore-with-deletions-prod.sh, an external reference
# service in its own container (https, scripts/ledger-reference-server.mjs), synthetic accounts only.
# Creates ONLY containers, volumes and a network named amanah-fastf-probe-* and removes them at the end
# (images amanah-app:fastf-probe / amanah-migrate:fastf-probe are kept: no image deletion without owner approval).
#
#   msc-resource run --project amanah-app --type backend-test --wait 3600 -- scripts/testing/prod-restore-probe.sh
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
P=amanah-fastf-probe
PORT="${PROBE_PORT:-3291}"
IMAGE="${PROBE_IMAGE:-amanah-app:fastf-probe}"
MIGRATE_IMAGE="${PROBE_MIGRATE_IMAGE:-amanah-migrate:fastf-probe}"
W="$(mktemp -d "${TMPDIR:-/tmp}/$P.XXXXXX")"
RESULTS=()
ok() { echo "OK   $*"; RESULTS+=("OK   $*"); }
bad() { echo "FAIL $*"; RESULTS+=("FAIL $*"); }
rnd() { openssl rand -hex "$1"; }
b64() { openssl rand -base64 32 | tr -d '\n'; }

export COMPOSE_PROJECT_NAME="$P"
COMPOSE="$ROOT/deploy/production/docker-compose.release.yml:$W/override.yml"
ENV_FILE="$W/.env.production"
files=(-f "$ROOT/deploy/production/docker-compose.release.yml" -f "$W/override.yml")
# Clean environment (first run 02.12.2026: the shell's OPENAI_API_KEY reached the app through compose interpolation,
# and the app correctly refused to start, T-2).
dc() { env -i PATH="$PATH" HOME="$HOME" COMPOSE_PROJECT_NAME="$P" docker compose "${files[@]}" --env-file "$ENV_FILE" "$@"; }
ops() { COMPOSE="$COMPOSE" ENV_FILE="$ENV_FILE" "$ROOT/deploy/production/ledger-ops.sh" "$@"; }
SMTP="$P-smtp"
cleanup() {
  dc down -v --remove-orphans >/dev/null 2>&1
  docker rm -f "$SMTP" >/dev/null 2>&1
  rm -rf "$W" 2>/dev/null
}
trap cleanup EXIT

for img in "$IMAGE" "$MIGRATE_IMAGE"; do docker image inspect "$img" >/dev/null 2>&1 || { echo "FAIL image $img missing (build it first)"; exit 1; }; done
ss -ltn | grep -q ":$PORT " && { echo "FAIL port $PORT in use"; exit 1; }

# ---------- configuration (synthetic secrets, this run only) ----------
mkdir -p "$W/certs" "$W/backups" "$W/save"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=probe-ca -keyout "$W/certs/ca.key" -out "$W/certs/ca.pem" >/dev/null 2>&1
openssl req -newkey rsa:2048 -nodes -subj /CN=reference -keyout "$W/certs/ref.key" -out "$W/certs/ref.csr" >/dev/null 2>&1
printf 'subjectAltName=DNS:reference\n' > "$W/certs/ext"
openssl x509 -req -in "$W/certs/ref.csr" -CA "$W/certs/ca.pem" -CAkey "$W/certs/ca.key" -CAcreateserial -days 1 -extfile "$W/certs/ext" -out "$W/certs/ref.pem" >/dev/null 2>&1
chmod 644 "$W/certs/"*
PGPW="$(rnd 16)"; SECRET="$(rnd 32)"; REFTOKEN="$(rnd 24)"
cat > "$ENV_FILE" <<ENV
AMANAH_RELEASE_IMAGE=$IMAGE
POSTGRES_USER=probe
POSTGRES_PASSWORD=$PGPW
POSTGRES_DB=amanah_probe
DATABASE_URL=postgresql://probe:$PGPW@postgres:5432/amanah_probe
SESSION_SECRET=$SECRET
AMANAH_DATA_KEYS=p1:$(b64)
AMANAH_DATA_KEY_ACTIVE=p1
AMANAH_PUBLIC_BASE_URL=http://127.0.0.1:$PORT
NEXT_PUBLIC_SITE_URL=http://127.0.0.1:$PORT
AMANAH_DELETION_LEDGER=required
AMANAH_DELETION_LEDGER_KEYS=l1:$(b64)
AMANAH_BACKUP_MAX_RETENTION_DAYS=30
AMANAH_DELETION_LEDGER_REFERENCE=http
AMANAH_DELETION_LEDGER_REFERENCE_URL=https://reference:8787
AMANAH_DELETION_LEDGER_REFERENCE_TOKEN=$REFTOKEN
AMANAH_DELETION_LEDGER_REFERENCE_INSTANCE=probe
NODE_EXTRA_CA_CERTS=/certs/ca.pem
REFERENCE_CLOCK_OFFSET_MS=0
ENV
cat > "$W/override.yml" <<YML
services:
  postgres:
    container_name: $P-postgres
  app:
    container_name: $P-app
    ports: !override
      - "127.0.0.1:$PORT:3000"
    volumes:
      - $W/certs:/certs:ro
  reference:
    image: node:24-alpine
    container_name: $P-reference
    command: ["node", "/srv/ledger-reference-server.mjs", "8787"]
    environment:
      REFERENCE_TOKEN: \${AMANAH_DELETION_LEDGER_REFERENCE_TOKEN}
      REFERENCE_DATA: /data
      REFERENCE_TLS_CERT: /certs/ref.pem
      REFERENCE_TLS_KEY: /certs/ref.key
      REFERENCE_CLOCK_OFFSET_MS: \${REFERENCE_CLOCK_OFFSET_MS:-0}
    volumes:
      - $ROOT/scripts/ledger-reference-server.mjs:/srv/ledger-reference-server.mjs:ro
      - $W/certs:/certs:ro
      - reference_data:/data
    networks:
      - amanah_internal
networks:
  amanah_internal:
    name: $P-net
    external: false
volumes:
  amanah_pg_prod:
    name: $P-pg
    external: false
  amanah_deletion_ledger:
    name: $P-ledger
  amanah_deletion_ledger_head:
    name: $P-ledger-head
  amanah_deletion_ledger_mark:
    name: $P-ledger-mark
  reference_data:
    name: $P-refdata
YML
dc config -q || { echo "FAIL compose configuration"; exit 1; }

psqlq() { docker exec -i "$P-postgres" psql -X -At -q -U probe -d amanah_probe -v ON_ERROR_STOP=1 "$@"; }
health() { curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:$PORT/api/health"; }
wait_health() { for _ in $(seq 1 90); do [ "$(health)" = 200 ] && return 0; sleep 1; done; return 1; }
# No "docker logs | grep -q" here: with pipefail, grep -q ends at the first match, docker logs dies of SIGPIPE (141)
# and a line that is there counts as missing.
logs_have() { grep -q -- "$1" <<<"$(docker logs "$P-app" 2>&1)"; }
refused_with() { # $1 code: app start must be refused with this code
  dc up -d app >/dev/null 2>&1
  for _ in $(seq 1 90); do logs_have "ALARM start refused: $1" && break; sleep 1; done
  local served; served="$(health)"
  dc stop app >/dev/null 2>&1
  logs_have "ALARM start refused: $1" && [ "$served" != 200 ] && return 0
  echo "     refused_with $1 failed: health answered $served; app log (ALARM lines, then tail):"
  docker logs "$P-app" 2>&1 | grep ALARM | tail -n 10 | sed 's/^/     app: /'
  docker logs --tail 20 "$P-app" 2>&1 | sed 's/^/     app: /'
  return 1
}
start_ok() { dc up -d app >/dev/null 2>&1 && wait_health; }
exists() { [ "$(psqlq -c "SELECT count(*) FROM users WHERE id='$1'")" = 1 ]; }
backup() { local f="$W/backups/amanah_amanah_probe_$(date +%Y%m%d_%H%M%S).sql.gz"; docker exec "$P-postgres" pg_dump -U probe -d amanah_probe --no-owner --no-acl | gzip > "$f"; echo "$f"; }
manual_restore() { docker exec "$P-postgres" dropdb --force -U probe amanah_probe && docker exec "$P-postgres" createdb -U probe amanah_probe && gunzip -c "$1" | psqlq >/dev/null; }
save_ledger() { docker run --rm -v "$P-ledger:/l" -v "$P-ledger-head:/h" -v "$P-ledger-mark:/m" -v "$W/save:/save" alpine:3 tar -C / -cf /save/ledger.tar l h m; }
load_ledger() { docker run --rm -v "$P-ledger:/l" -v "$P-ledger-head:/h" -v "$P-ledger-mark:/m" -v "$W/save:/save" alpine:3 sh -c 'rm -rf /l/* /h/* /m/* && tar -C / -xpf /save/ledger.tar'; }
in_volume() { docker run --rm -v "$P-ledger:/l" -v "$P-ledger-head:/h" -v "$P-ledger-mark:/m" alpine:3 sh -c "$1"; }
PW_HASH() { node -e 'const c=require("crypto");const s=c.randomBytes(16).toString("hex");process.stdout.write("scrypt:"+s+":"+c.scryptSync(process.argv[1],s,64).toString("hex"))' "$1"; }
cookie_for() { # $1 email → "name=value" of the session cookie (or empty)
  curl -s -D - -o /dev/null -H 'content-type: application/json' -H "origin: http://127.0.0.1:$PORT" \
    --data "{\"email\":\"$1\",\"password\":\"probe-passwort-1\"}" "http://127.0.0.1:$PORT/api/auth/login" \
    | tr -d '\r' | grep -i '^set-cookie:' | head -1 | sed -E 's/^[Ss]et-[Cc]ookie: ([^;]*);.*/\1/'
}
delete_account() { # $1 email → HTTP status of DELETE /api/account
  local c; c="$(cookie_for "$1")"
  curl -s -o /dev/null -w '%{http_code}' -X DELETE -H 'content-type: application/json' -H "origin: http://127.0.0.1:$PORT" \
    -H "cookie: $c" --data '{"password":"probe-passwort-1"}' "http://127.0.0.1:$PORT/api/account"
}

# ---------- 1. stack, migrations, first switch-on ----------
dc up -d postgres reference >/dev/null 2>&1
for _ in $(seq 1 60); do docker exec "$P-postgres" pg_isready -U probe -d amanah_probe >/dev/null 2>&1 && break; sleep 1; done
docker run --rm --network "$P-net" -e DATABASE_URL="postgresql://probe:$PGPW@postgres:5432/amanah_probe" "$MIGRATE_IMAGE" >/dev/null 2>&1 \
  && ok "migrations applied with the migrate image ($(psqlq -c 'SELECT count(*) FROM _prisma_migrations'))" || bad "migrations"
out="$(AMANAH_LEDGER_INIT=yes ops init 2>&1)"
echo "$out" | grep -q '"initialised":true' && echo "$out" | grep -q '"reference":true' \
  && ok "ledger-ops init in the release image: genesis, signed anchor, external reference" || bad "init: $out"
in_volume 'stat -c "%u %a %n" /l/deletions.jsonl /h/head.json /m/watermark.json' > "$W/owners"
grep -vq "^1001 600" "$W/owners" && bad "ledger file owner/mode: $(tr '\n' ';' < "$W/owners")" || ok "ledger files owned by the app user (uid 1001), mode 600 (written in the one-off container)"
start_ok && ok "app started (gate opened after the reconciliation), /api/health 200" || bad "app start"

# ---------- 2. synthetic accounts, backups, deletions through the app ----------
H="$(PW_HASH probe-passwort-1)"
for u in keep gone pwchange outage later; do
  psqlq -c "INSERT INTO users (id,email,name,password_hash,created_at,updated_at,email_verified_at) VALUES ('probe-$u','probe-$u@test.invalid','Probe','$H',now()-interval '1 hour',now(),now()-interval '1 hour')"
done
psqlq -c "DELETE FROM users WHERE id='probe-later'"
OLD="$(backup)"; sleep 2
psqlq -c "INSERT INTO users (id,email,name,password_hash,created_at,updated_at,email_verified_at) VALUES ('probe-later','probe-later@test.invalid','Probe','$H',now(),now(),now())"
docker exec "$P-postgres" psql -q -U probe -d amanah_probe -c "SELECT 1" >/dev/null
sleep 2; NEW="$(backup)"; sleep 2
st="$(delete_account probe-gone@test.invalid)"; [ "$st" = 200 ] && ok "account deleted through the app (ledger + reference)" || bad "account deletion HTTP $st"
TOKEN="probe-reset-link-value-for-the-synthetic-account"
TH="$(node -e 'process.stdout.write(require("crypto").createHash("sha256").update(process.argv[1]+":"+process.argv[2]).digest("hex"))' "$SECRET" "$TOKEN")"
psqlq -c "INSERT INTO auth_tokens (id,token_hash,user_id,purpose,expires_at) VALUES ('t-probe','$TH','probe-pwchange','reset_password',now()+interval '1 hour')"
st="$(curl -s -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -H "origin: http://127.0.0.1:$PORT" --data "{\"token\":\"$TOKEN\",\"password\":\"probe-passwort-2\"}" "http://127.0.0.1:$PORT/api/auth/password-reset/confirm")"
[ "$st" = 200 ] && ok "password changed through the app (recorded)" || bad "password change HTTP $st"
exists probe-gone && bad "deleted account still present" || true

# ---------- 3. regular restore (newest backup) ----------
dc stop app >/dev/null 2>&1
out="$(COMPOSE="$COMPOSE" ENV_FILE="$ENV_FILE" RESTORE_CONFIRM=RESTORE START_APP=yes "$ROOT/deploy/production/restore-with-deletions-prod.sh" "$NEW" 2>&1)"
echo "$out" | sed 's/^/     /'
wait_health && ! exists probe-gone && exists probe-keep && exists probe-later \
  && [ "$(psqlq -c "SELECT password_hash FROM users WHERE id='probe-pwchange'")" = "!restore-reset-required" ] \
  && [ "$(psqlq -c 'SELECT count(*) FROM sessions')" = 0 ] \
  && ok "regular restore: deleted account stays deleted, old password unusable, sessions ended, app serves again" || bad "regular restore"

# ---------- 4. older backup ----------
dc stop app >/dev/null 2>&1
COMPOSE="$COMPOSE" ENV_FILE="$ENV_FILE" RESTORE_CONFIRM=RESTORE START_APP=yes "$ROOT/deploy/production/restore-with-deletions-prod.sh" "$OLD" >/dev/null 2>&1
wait_health && ! exists probe-gone && exists probe-keep && ! exists probe-later \
  && ok "older backup: already deleted account not back, state of that backup otherwise" || bad "older backup"

# ---------- 5. manual psql restore while the app runs: restore lock ----------
manual_restore "$NEW" && exists probe-gone && ok "manual psql restore by hand brought the deleted account back (as an attacker would)"
c1="$(health)"
for _ in $(seq 1 30); do [ "$(health)" = 200 ] && break; sleep 1; done
[ "$c1" = 503 ] && logs_have "database set back under the running application" && ! exists probe-gone \
  && ok "restore lock: first request after the restore answered $c1, gate closed until the reconciliation, account deleted again" || { bad "restore lock (first answer $c1)"; docker logs --tail 40 "$P-app" 2>&1 | sed 's/^/     app: /'; }

# ---------- 6. short database outage without restore: no false password replacement ----------
psqlq -c "UPDATE users SET password_hash='$H' WHERE id='probe-outage'"
before="$(psqlq -c "SELECT password_hash FROM users WHERE id='probe-outage'")"
docker stop "$P-postgres" >/dev/null; sleep 5; docker start "$P-postgres" >/dev/null
for _ in $(seq 1 60); do docker exec "$P-postgres" pg_isready -U probe -d amanah_probe >/dev/null 2>&1 && break; sleep 1; done
for _ in $(seq 1 60); do [ "$(health)" = 200 ] && break; sleep 1; done
sleep 3; c="$(cookie_for probe-outage@test.invalid)"
[ -n "$c" ] && [ "$(psqlq -c "SELECT password_hash FROM users WHERE id='probe-outage'")" = "$before" ] \
  && ok "short database outage: password untouched, login works afterwards" || bad "database outage (cookie '${c:0:12}')"

# ---------- 7. missing and damaged ledger files ----------
dc stop app >/dev/null 2>&1; save_ledger
in_volume 'rm -f /l/deletions.jsonl'
refused_with ledger_lost && ok "missing ledger file: start refused (ledger_lost), nothing served" || bad "missing ledger"
load_ledger
in_volume "sed -i 's/account_deleted/folder_deleted/' /l/deletions.jsonl"
refused_with ledger_tampered && ok "damaged ledger file: start refused (ledger_tampered)" || bad "damaged ledger"
load_ledger
start_ok && ok "ledger files back: start ok" || bad "start after ledger repair"

# ---------- 8. manipulated database anchor (row copied from the current database into an older one) ----------
dc stop app >/dev/null 2>&1
row="$(psqlq -c "SELECT epoch||'|'||seq||'|'||mac FROM deletion_ledger_anchor WHERE id=1")"
manual_restore "$OLD"
IFS='|' read -r e s m <<< "$row"
psqlq -c "UPDATE deletion_ledger_anchor SET epoch=$e, seq=$s, mac='$m' WHERE id=1"
refused_with anchor_transplanted && ok "manipulated anchor (current row in an older database): start refused (anchor_transplanted)" || bad "manipulated anchor"
COMPOSE="$COMPOSE" ENV_FILE="$ENV_FILE" RESTORE_CONFIRM=RESTORE START_APP=yes "$ROOT/deploy/production/restore-with-deletions-prod.sh" "$NEW" >/dev/null 2>&1
wait_health && ok "recovered with restore-with-deletions-prod.sh" || bad "recovery after anchor case"

# ---------- 9. snapshot: database, ledger and all local control files set back together ----------
dc stop app >/dev/null 2>&1; save_ledger; SNAP="$(backup)"; cp "$W/save/ledger.tar" "$W/save/snapshot.tar"
start_ok
st="$(delete_account probe-keep@test.invalid)"; [ "$st" = 200 ] || bad "deletion before snapshot rollback HTTP $st"
dc stop app >/dev/null 2>&1
rm -f "$W/save/ledger.tar"; cp "$W/save/snapshot.tar" "$W/save/ledger.tar"; load_ledger; manual_restore "$SNAP"
refused_with ledger_stale && ok "snapshot rollback of database + ledger + head + watermark: start refused (ledger_stale) by the external reference" || bad "snapshot rollback"
# operator path back: the newest ledger is lost on this server; the reference keeps the start blocked (fail closed)
COMPOSE="$COMPOSE" ENV_FILE="$ENV_FILE" RESTORE_CONFIRM=RESTORE "$ROOT/deploy/production/restore-with-deletions-prod.sh" "$SNAP" >/dev/null 2>&1 \
  && bad "restore with the rolled-back ledger went through" || ok "restore-with-deletions-prod.sh also refuses the rolled-back ledger (reference)"

# ---------- 10. clock and reachability of the external reference ----------
cp "$W/save/ledger.tar" "$W/save/keep.tar"
# put the stack back into a consistent state: new ledger epoch accepted on purpose (operator decision in a real case)
in_volume 'rm -f /l/RESTORE_PENDING'
dc stop app >/dev/null 2>&1
dc up -d --force-recreate reference >/dev/null 2>&1 && sleep 2
sed -i 's/^REFERENCE_CLOCK_OFFSET_MS=.*/REFERENCE_CLOCK_OFFSET_MS=10800000/' "$ENV_FILE"
dc up -d --force-recreate reference >/dev/null 2>&1; sleep 2
refused_with clock_mismatch && ok "clock 3 h behind the reference's clock: start refused (clock_mismatch) — before any other check" || bad "clock check"
sed -i 's/^REFERENCE_CLOCK_OFFSET_MS=.*/REFERENCE_CLOCK_OFFSET_MS=0/' "$ENV_FILE"
dc up -d --force-recreate reference >/dev/null 2>&1; sleep 2
dc stop reference >/dev/null 2>&1
refused_with reference_unreachable && ok "external reference unreachable: start refused (reference_unreachable)" || bad "reference unreachable"
dc up -d reference >/dev/null 2>&1

# ---------- 11. alarm delivery: app ALARM lines → prod-check.sh (real docker) → mail to a test mailbox ----------
mkdir -p "$W/smtp" "$W/base/bin" "$W/base/backups"; chmod 777 "$W/smtp"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -keyout "$W/smtp/k.pem" -out "$W/smtp/c.pem" >/dev/null 2>&1; chmod 644 "$W/smtp/"*
SPW="synthetic-smtp-password-of-the-probe"
docker run -d --rm --name "$SMTP" --network host --memory 128m -v "$ROOT/scripts/testing:/t:ro" -v "$W/smtp:/smtp" python:3.12-bookworm \
  sh -c "python3 -I /t/fake_smtp_server.py --out /smtp/sessions.jsonl --cert /smtp/c.pem --key /smtp/k.pem --behavior ok --expect-pass '$SPW' > /smtp/port" >/dev/null
for _ in $(seq 1 50); do [ -s "$W/smtp/port" ] && break; sleep 0.2; done
SPORT="$(head -1 "$W/smtp/port" | tr -dc 0-9)"
B="$W/base"
cp "$ROOT/deploy/production/prod-check.sh" "$ROOT/deploy/production/check-retention.sh" "$B/"; cp "$ROOT/scripts/staging-alert.sh" "$ROOT/scripts/staging-alert-mail.py" "$B/bin/"
printf '#!/usr/bin/env bash\necho "OK    Image (probe)"\n' > "$B/verify-production-image.sh"; chmod +x "$B"/*.sh "$B/bin/staging-alert.sh"
printf 'date=%s\nexit=0\n' "$(date -Iseconds)" > "$B/state-retention.last"
printf 'AMANAH_SMTP_HOST=127.0.0.1\nAMANAH_SMTP_PORT=%s\nAMANAH_SMTP_USER=monitoring-login\nAMANAH_SMTP_PASSWORD=%s\nAMANAH_MAIL_FROM=monitoring@ops.invalid\n' "$SPORT" "$SPW" > "$B/.env.production"
printf 'ALERT_EXTERNAL=true\nALERT_MAIL=true\nALERT_SMTP_FROM_APP_ENV=true\nALERT_MAIL_TO=owner@ops.invalid\nALERT_SMTP_CAFILE=%s\nALERT_SMTP_TIMEOUT=10\n' "$W/smtp/c.pem" > "$B/alert.env"
BASE="$B" APP_CONTAINER="$P-app" ALERTS="$W/alerts.log" LOG="$W/check.log" ALERT_STATE_DIR="$W/state" bash "$B/prod-check.sh" >/dev/null 2>&1
for _ in $(seq 1 50); do [ -s "$W/smtp/sessions.jsonl" ] && break; sleep 0.2; done
if [ -s "$W/smtp/sessions.jsonl" ] && python3 -I - "$W/smtp/sessions.jsonl" "$SPW" <<'PY'
import json, sys
s = [json.loads(l) for l in open(sys.argv[1]) if l.strip()][-1]
d = s.get("data") or ""
ok = s["tls"] and s["auth_pass_ok"] and s["rcpt"] == ["owner@ops.invalid"] and "Loeschprotokoll" in d and "ALARM" in d and sys.argv[2] not in d
sys.exit(0 if ok else 1)
PY
then ok "alarm delivered: deletion-ledger ALARM of the app container → prod-check.sh → mail (STARTTLS, login) in the test mailbox"
else bad "alarm delivery ($(tail -2 "$W/alerts.log" 2>/dev/null | tr '\n' ';'))"; fi

echo
echo "===== summary ====="
printf '%s\n' "${RESULTS[@]}"
fails="$(printf '%s\n' "${RESULTS[@]}" | grep -c '^FAIL')"
echo "FAILS=$fails"
[ "$fails" -eq 0 ]
