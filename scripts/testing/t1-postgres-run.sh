#!/usr/bin/env bash
# Integration tests against a real PostgreSQL: starts ONE throw-away container (loopback port only, data in RAM),
# applies all migrations, runs the given test files (default: T-1 purge and the deletion-ledger restore) and
# removes exactly that container again. Touches no other container. Wrap it for the shared machine:
#   msc-resource run --project amanah-app --type backend-test --wait 3600 -- scripts/testing/t1-postgres-run.sh [files]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
NAME="amanah-t1test-$$-$(date +%s)"
PW="$(openssl rand -hex 16)"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --rm --name "$NAME" -p 127.0.0.1::5432 --memory 512m --cpus 1 \
  -e POSTGRES_USER=t1test -e POSTGRES_PASSWORD="$PW" -e POSTGRES_DB=t1test --tmpfs /var/lib/postgresql/data \
  "${PG_IMAGE:-postgres:16-alpine}" >/dev/null
for _ in $(seq 1 60); do
  [ "$(docker logs "$NAME" 2>&1 | grep -c 'ready to accept connections')" -ge 2 ] && break
  sleep 1
done
PORT="$(docker port "$NAME" 5432/tcp | head -1 | sed 's/.*://')"
URL="postgresql://t1test:${PW}@127.0.0.1:${PORT}/t1test?schema=public"
echo "container $NAME on 127.0.0.1:$PORT (throw-away)"
DATABASE_URL="$URL" npx prisma migrate deploy >/dev/null
echo "OK   migrations applied: $(docker exec "$NAME" psql -At -U t1test -d t1test -c 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL')"
FILES=("$@")
[ ${#FILES[@]} -gt 0 ] || FILES=(src/__tests__/t1-postgres.integration.test.ts src/__tests__/t3-ledger-restore.integration.test.ts)
rc=0
AMANAH_PG_TEST_URL="$URL" AMANAH_PG_TEST_CONTAINER="$NAME" npx vitest run "${FILES[@]}" --reporter=verbose --no-file-parallelism || rc=$?
if [ "$#" -eq 0 ]; then
  # The existing Postgres integration tests of the project (otherwise skipped without a database), same database.
  docker exec "$NAME" psql -q -U t1test -d t1test -c "TRUNCATE users, deletion_ledger_anchor, auth_rate_limits, data_key_references CASCADE" >/dev/null
  DATABASE_URL="$URL" AMANAH_SERVER_STORAGE=postgres npx vitest run src/__tests__/postgres*.test.ts --reporter=verbose --no-file-parallelism || rc=$?
fi
exit "$rc"
