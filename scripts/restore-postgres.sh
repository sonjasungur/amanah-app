#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

ENV_FILE="${ENV_FILE:-.env.production}"
CONTAINER="${POSTGRES_CONTAINER:-amanah-postgres}"
BACKUP_FILE="${1:-}"

if [[ -z "$BACKUP_FILE" ]]; then
  echo "Usage: $0 <backup.sql.gz | backup.sql.gz.age>  (age: BACKUP_AGE_IDENTITY=/path/to/identity)" >&2
  exit 1
fi

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "Backup file not found: $BACKUP_FILE" >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing $ENV_FILE" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

POSTGRES_USER="${POSTGRES_USER:-amanah}"
POSTGRES_DB="${POSTGRES_DB:-amanah}"

# T-3 (Fable H3): a plain restore brings back everything deleted after the backup was taken (accounts, folders,
# withdrawn consents, removed unconfirmed registrations). Therefore:
#   - deletion ledger on: refused everywhere; restore-with-deletions.sh applies the deletions again;
#   - production (container amanah-postgres, database amanah, or no explicit staging/development env): refused
#     without exception and without any override variable;
#   - only an explicit staging or development environment with its own container and database may restore here.
if [[ "${AMANAH_DELETION_LEDGER:-}" == "required" ]]; then
  echo "Refused: the deletion ledger is on. Use scripts/restore-with-deletions.sh so that deletions since the backup are applied again." >&2
  exit 1
fi
case "${AMANAH_DEPLOYMENT_ENV:-}" in
  staging|development) target_env="$AMANAH_DEPLOYMENT_ENV" ;;
  *) target_env="production" ;;
esac
if [[ "$target_env" == "production" || "$CONTAINER" == "amanah-postgres" || "$POSTGRES_DB" == "amanah" ]]; then
  echo "Refused: restore into production without the deletion ledger would bring deleted accounts and data back." >&2
  echo "Switch the ledger on (docs/strategy/39, owner approval) and use scripts/restore-with-deletions.sh." >&2
  exit 1
fi

echo "WARNING: This will overwrite database '$POSTGRES_DB' in container '$CONTAINER'."
read -r -p "Type RESTORE to continue: " confirm
if [[ "$confirm" != "RESTORE" ]]; then
  echo "Aborted."
  exit 1
fi

if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "Postgres container '$CONTAINER' is not running." >&2
  exit 1
fi

echo "Restoring from $BACKUP_FILE ..."
if [[ "$BACKUP_FILE" == *.age ]]; then
  : "${BACKUP_AGE_IDENTITY:?BACKUP_AGE_IDENTITY must point to the age identity file}"
  "${AGE_BIN:-age}" -d -i "$BACKUP_AGE_IDENTITY" < "$BACKUP_FILE" | gunzip -c | docker exec -i "$CONTAINER" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1
else
  gunzip -c "$BACKUP_FILE" | docker exec -i "$CONTAINER" psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1
fi
echo "Restore complete."
