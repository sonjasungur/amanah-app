#!/usr/bin/env bash
# Start-up gate of the deletion ledger against the real production build (.next, `next start`): proves that
# instrumentation and proxy share the readiness gate and that a start without a valid ledger is refused.
# Memory storage, synthetic key, temporary ledger folders; stops only the server it started itself.
#   msc-resource run --project amanah-app --type backend-test --wait 3600 -- scripts/testing/ledger-gate-start.sh
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
PORT="${LEDGER_GATE_PORT:-3197}"
W="$(mktemp -d "${TMPDIR:-/tmp}/amanah-ledger-gate.XXXXXX")"
PID=""
# next start runs the server in a child process: stop exactly the listener on our port that runs in this worktree.
stop() {
  [ -n "$PID" ] && kill "$PID" 2>/dev/null
  for p in $(ss -ltnp 2>/dev/null | grep ":$PORT " | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do
    [ "$(readlink "/proc/$p/cwd" 2>/dev/null)" = "$ROOT" ] && kill "$p" 2>/dev/null
  done
  for _ in $(seq 1 30); do ss -ltn | grep -q ":$PORT " || break; sleep 0.5; done
  [ -n "$PID" ] && wait "$PID" 2>/dev/null
  PID=""
}
cleanup() { stop; rm -rf "$W"; }
trap cleanup EXIT
ok() { echo "OK   $*"; }
bad() { echo "FAIL $*"; exit 1; }
export AMANAH_DELETION_LEDGER=required AMANAH_DELETION_LEDGER_DIR="$W/ledger" AMANAH_DELETION_LEDGER_HEAD="$W/head/head.json" \
  AMANAH_DELETION_LEDGER_WATERMARK="$W/mark/watermark.json" AMANAH_BACKUP_MAX_RETENTION_DAYS=30 \
  AMANAH_DELETION_LEDGER_KEYS="g:$(node -e 'process.stdout.write(Buffer.alloc(32,5).toString("base64"))')"
unset DATABASE_URL AMANAH_SERVER_STORAGE
ss -ltn | grep -q ":$PORT " && bad "port $PORT in use"

start() { # $1 log
  npx next start -p "$PORT" > "$1" 2>&1 &
  PID=$!
}
wait_http() { for _ in $(seq 1 60); do curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT$1" 2>/dev/null | grep -qx "$2" && return 0; kill -0 "$PID" 2>/dev/null || return 1; sleep 1; done; return 1; }

# A: no ledger at all → the start is refused, nothing is served
start "$W/a.log"
for _ in $(seq 1 60); do kill -0 "$PID" 2>/dev/null || break; sleep 1; done
if kill -0 "$PID" 2>/dev/null; then bad "A: server still running without ledger"; fi
wait "$PID"; rc=$?; PID=""
grep -q "ALARM start refused: ledger_missing" "$W/a.log" && ok "A: missing ledger → start refused (exit $rc, ledger_missing)" || bad "A: $(tail -3 "$W/a.log")"

# B: ledger created by the operator tool → start, gate opens, pages and health answer
AMANAH_LEDGER_INIT=yes node scripts/deletion-ledger.mjs init > "$W/init.out" 2>&1 || bad "init: $(cat "$W/init.out")"
ok "B: ledger initialised: $(cat "$W/init.out")"
start "$W/b.log"
wait_http /api/health 200 || bad "B: health not 200: $(tail -5 "$W/b.log")"
ok "B: /api/health 200 after the reconciliation"
code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/")"; [ "$code" = 200 ] && ok "B: / 200" || bad "B: / $code"
code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/login")"; [ "$code" = 200 ] && ok "B: /login 200" || bad "B: /login $code"
stop

# C: damaged ledger → the start is refused again
sed -i 's/"genesis"/"checkpoint"/' "$W/ledger/deletions.jsonl"
start "$W/c.log"
for _ in $(seq 1 60); do kill -0 "$PID" 2>/dev/null || break; sleep 1; done
if kill -0 "$PID" 2>/dev/null; then bad "C: server still running with a damaged ledger"; fi
wait "$PID"; PID=""
grep -q "ALARM start refused: ledger_tampered" "$W/c.log" && ok "C: damaged ledger → start refused (ledger_tampered)" || bad "C: $(tail -3 "$W/c.log")"
echo "OK   ledger gate verified against the production build"
