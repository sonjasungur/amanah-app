#!/usr/bin/env bash
# Deletion-ledger operator commands in the production arrangement (Fable NP2-H4): run INSIDE a one-off container of
# the release image with the same environment and the same three ledger volumes as the app, as the app user (files
# keep owner and mode). Works while the app container is stopped.
#
#   COMPOSE=/opt/amanah-prod/docker-compose.release.yml ENV_FILE=/opt/amanah-prod/.env.production \
#     deploy/production/ledger-ops.sh <status|verify|init|lock|unlock|replay --backup-taken-at=ISO|confirm-fresh --external=…|
#                                      reference-status|purge|…>
# An external head copy for confirm-fresh/sign-anchor is passed with EXTERNAL_HEAD=/path/on/host (mounted read-only).
set -euo pipefail
COMPOSE="${COMPOSE:-/opt/amanah-prod/docker-compose.release.yml}"
ENV_FILE="${ENV_FILE:-/opt/amanah-prod/.env.production}"
SERVICE="${APP_SERVICE:-app}"
extra=()
if [[ -n "${EXTERNAL_HEAD:-}" ]]; then
  [[ -f "$EXTERNAL_HEAD" ]] || { echo "EXTERNAL_HEAD not found" >&2; exit 2; }
  extra+=(-v "$EXTERNAL_HEAD:/external/head.json:ro")
fi
# Operator switches only for this one command (never stored in the env file).
for v in AMANAH_LEDGER_INIT AMANAH_LEDGER_REPAIR AMANAH_LEDGER_ACCEPT_LOSS; do
  [[ -n "${!v:-}" ]] && extra+=(-e "$v=${!v}")
done
# COMPOSE may list several files separated by ":" (e.g. release file plus an override); COMPOSE_PROJECT_NAME is honoured.
files=(); IFS=: read -ra parts <<< "$COMPOSE"; for f in "${parts[@]}"; do files+=(-f "$f"); done
# Clean environment: compose interpolation would otherwise prefer variables of the operator's shell over the env file
# (found in the local probe 02.12.2026: an OPENAI_API_KEY of the shell reached the app container).
exec env -i PATH="$PATH" HOME="${HOME:-/root}" ${COMPOSE_PROJECT_NAME:+COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME"} \
  docker compose "${files[@]}" --env-file "$ENV_FILE" run --rm --no-deps -T "${extra[@]}" --entrypoint node "$SERVICE" \
  scripts/deletion-ledger.mjs "$@"
