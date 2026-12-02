#!/usr/bin/env bash
# Restore in the PRODUCTION ARRANGEMENT (release image, Docker volumes) so that nothing deleted since the backup comes
# back (Fable NP2-H4). The ledger commands run in a one-off container of the release image (ledger-ops.sh), the
# database is loaded with psql inside the postgres container. The app must be stopped; the lock set first keeps it
# from starting until the deletions are applied and the external reference is updated. Any failure leaves the lock.
#
#   COMPOSE=… ENV_FILE=… [BACKUP_AGE_IDENTITY=<key>] deploy/production/restore-with-deletions-prod.sh <backup.sql.gz[.age]>
#   RESTORE_CONFIRM=RESTORE skips the prompt. START_APP=yes starts the app afterwards (it reconciles again at start).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE="${COMPOSE:-/opt/amanah-prod/docker-compose.release.yml}"
ENV_FILE="${ENV_FILE:-/opt/amanah-prod/.env.production}"
BACKUP_FILE="${1:-}"
[[ -n "$BACKUP_FILE" && -f "$BACKUP_FILE" ]] || { echo "FAIL backup file not found" >&2; exit 1; }
files=(); IFS=: read -ra parts <<< "$COMPOSE"; for f in "${parts[@]}"; do files+=(-f "$f"); done
# Clean environment for compose: only the env file counts, never variables of the operator's shell.
dc() { env -i PATH="$PATH" HOME="${HOME:-/root}" ${COMPOSE_PROJECT_NAME:+COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME"} docker compose "${files[@]}" --env-file "$ENV_FILE" "$@"; }
ops() { COMPOSE="$COMPOSE" ENV_FILE="$ENV_FILE" "$HERE/ledger-ops.sh" "$@"; }
val() { grep -m1 "^$1=" "$ENV_FILE" | cut -d= -f2- | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//'; }
DB_USER="$(val POSTGRES_USER)"; DB_USER="${DB_USER:-amanah}"
DB_NAME="$(val POSTGRES_DB)"; DB_NAME="${DB_NAME:-amanah}"
[[ "$(val AMANAH_DELETION_LEDGER)" == "required" ]] || { echo "FAIL deletion ledger is not switched on" >&2; exit 1; }
PG="$(dc ps -q postgres)"; [[ -n "$PG" ]] || { echo "FAIL postgres container not running" >&2; exit 1; }
if [[ -n "$(dc ps -q --status running app)" ]]; then echo "FAIL application container is running: stop it first" >&2; exit 1; fi

stamp="$(basename "$BACKUP_FILE" | sed -nE 's/.*_([0-9]{8})_([0-9]{6}).*/\1 \2/p')"
taken_at=""
[[ -n "$stamp" ]] && taken_at="$(date -d "${stamp:0:8} ${stamp:9:2}:${stamp:11:2}:${stamp:13:2}" --iso-8601=seconds)"

if [[ "${RESTORE_CONFIRM:-}" != "RESTORE" ]]; then
  read -r -p "This replaces database '$DB_NAME'. Type RESTORE to continue: " answer
  [[ "$answer" == "RESTORE" ]] || { echo "Aborted."; exit 1; }
fi

ops lock >/dev/null && echo "OK   locked: application cannot start"
ops verify >/dev/null && echo "OK   ledger verified (in the release image, production volumes)"
docker exec "$PG" dropdb --if-exists --force -U "$DB_USER" "$DB_NAME"
docker exec "$PG" createdb -U "$DB_USER" "$DB_NAME"
if [[ "$BACKUP_FILE" == *.age ]]; then
  : "${BACKUP_AGE_IDENTITY:?BACKUP_AGE_IDENTITY must point to the age identity file}"
  "${AGE_BIN:-age}" -d -i "$BACKUP_AGE_IDENTITY" < "$BACKUP_FILE" | gunzip -c | docker exec -i "$PG" psql -q -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 >/dev/null
else
  gunzip -c "$BACKUP_FILE" | docker exec -i "$PG" psql -q -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 >/dev/null
fi
echo "OK   backup loaded"
# Schema: the backup must carry every migration of the release image (else run the migrate image first).
have="$(docker exec "$PG" psql -X -At -U "$DB_USER" -d "$DB_NAME" -c "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL")"
want="$(dc run --rm --no-deps -T --entrypoint sh app -c 'ls prisma/migrations | grep -vc lock')"
[[ "$have" == "$want" ]] || { echo "FAIL backup has $have migrations, image $want: run the migrate image, then replay (lock stays)" >&2; exit 1; }
echo "OK   schema matches the release image ($have migrations)"
applied="$(ops replay ${taken_at:+--backup-taken-at="$taken_at"})"
echo "OK   deletions applied, reference updated: $applied"
ops unlock >/dev/null && echo "OK   unlocked"
if [[ "${START_APP:-}" == "yes" ]]; then dc up -d app >/dev/null && echo "OK   application started (reconciles again before serving)"; fi
