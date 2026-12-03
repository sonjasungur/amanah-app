#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

ENV_FILE="${ENV_FILE:-.env.production}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

fail() { echo -e "${RED}✗${NC} $1" >&2; FAILED=1; }
pass() { echo -e "${GREEN}✓${NC} $1"; }

FAILED=0

echo "Amanah deploy preflight"
echo "======================="

# Owner 02.12.2026 (Strang D, Fable RC-M1): the bundle check of locked inheritance content runs on the real release
# artifact inside the image build (Dockerfile). The preflight requires that step and, if a build directory is given
# (AMANAH_BUILD_DIR, e.g. a copied .next from the image), runs the check against it as well.
if grep -qE '^RUN node scripts/check-erbrecht-bundle\.mjs \.next([[:space:]]|$)' Dockerfile 2>/dev/null; then
  pass "Dockerfile runs the inheritance bundle check after the build"
else
  fail "Dockerfile does not run scripts/check-erbrecht-bundle.mjs after npm run build"
fi
if [[ -n "${AMANAH_BUILD_DIR:-}" ]]; then
  if node scripts/check-erbrecht-bundle.mjs "$AMANAH_BUILD_DIR"; then
    pass "inheritance bundle check on $AMANAH_BUILD_DIR passed"
  else
    fail "inheritance bundle check on $AMANAH_BUILD_DIR failed"
  fi
fi

if [[ -x ./scripts/verify-deploy-remote.sh ]]; then
  ./scripts/verify-deploy-remote.sh
else
  fail "scripts/verify-deploy-remote.sh missing or not executable"
fi

if [[ ! -f "$ENV_FILE" ]]; then
  fail "$ENV_FILE missing — copy from .env.production.example"
else
  pass "$ENV_FILE exists"
fi

for f in "$COMPOSE_FILE" Dockerfile prisma/schema.prisma deploy/Caddyfile; do
  if [[ -f "$f" ]]; then pass "$f present"; else fail "$f missing"; fi
done

if command -v docker >/dev/null 2>&1; then
  if [[ -f "$ENV_FILE" ]]; then
    if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" config >/dev/null 2>&1; then
      pass "docker compose config valid"
    else
      fail "docker compose config invalid (check .env.production and compose file)"
    fi
  else
    echo "⚠ skipping docker compose config (no env file)"
  fi
else
  echo "⚠ docker not installed — skipping compose config validation"
fi

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a

  if command -v node >/dev/null 2>&1; then
    if node scripts/validate-production-env.mjs; then
      pass "production env validation passed"
    else
      fail "production env validation failed"
    fi
    # Owner 02.12.2026 (AB-7): per-text releases of the inheritance register (hash, subject areas, reports).
    if node scripts/validate-erbrecht-release.mjs; then
      pass "inheritance register release check passed"
    else
      fail "inheritance register release check failed"
    fi
    # Fable Strang C M1: content check of the editorial release of Islamic content (hash, subject areas, hard blocks).
    if node scripts/validate-islamic-release.mjs; then
      pass "islamic content release check passed"
    else
      fail "islamic content release check failed"
    fi
  else
    # Fable Nachprüfung R3: without node the content check of the Islamic release cannot run – abort, no warning only.
    fail "node not installed — islamic content release check (validate-islamic-release.mjs) cannot run"
    echo "⚠ node not installed — using bash env checks"
    [[ -n "${DATABASE_URL:-}" ]] && pass "DATABASE_URL set" || fail "DATABASE_URL missing"
    [[ -n "${SESSION_SECRET:-}" ]] && [[ ${#SESSION_SECRET} -ge 32 ]] && pass "SESSION_SECRET length OK" || fail "SESSION_SECRET invalid"
    [[ "${NEXT_PUBLIC_AUTH_MODE:-}" == "api" ]] && pass "NEXT_PUBLIC_AUTH_MODE=api" || fail "NEXT_PUBLIC_AUTH_MODE must be api"
    [[ "${NEXT_PUBLIC_STORAGE_MODE:-}" == "api" ]] && pass "NEXT_PUBLIC_STORAGE_MODE=api" || fail "NEXT_PUBLIC_STORAGE_MODE must be api"
    [[ "${AMANAH_SERVER_STORAGE:-}" == "postgres" ]] && pass "AMANAH_SERVER_STORAGE=postgres" || fail "AMANAH_SERVER_STORAGE must be postgres"
    case "${AMANAH_AI_PROVIDER:-rules}" in
      rules|none|disabled|off) pass "AI provider ${AMANAH_AI_PROVIDER:-rules} (no AI processing)" ;;
      *) fail "AI provider ${AMANAH_AI_PROVIDER} is not allowed in production (T-2)" ;;
    esac
    case "${AI_PROVIDER:-rules}" in
      rules|none|disabled|off) : ;;
      *) fail "AI_PROVIDER ${AI_PROVIDER} is not allowed in production (T-2)" ;;
    esac
    for v in AMANAH_AI_ENABLED AI_ENABLED NEXT_PUBLIC_AMANAH_AI_ENABLED; do
      case "${!v:-false}" in
        false|0|off|no|"") pass "$v off" ;;
        *) fail "$v must be false in production (T-2)" ;;
      esac
    done
    case "${AMANAH_EMBEDDING_PROVIDER:-none}" in none|disabled|off|"") : ;; *) fail "AMANAH_EMBEDDING_PROVIDER must be none (T-2)" ;; esac
    case "${AMANAH_KNOWLEDGE_RETRIEVAL:-keyword}" in keyword|"") : ;; *) fail "AMANAH_KNOWLEDGE_RETRIEVAL must be keyword (T-2)" ;; esac
    while IFS= read -r name; do
      if [[ -n "${!name:-}" ]]; then fail "$name must not be set in production (T-2, value not logged)"; fi
    done < <(compgen -e | grep -E '^(OPENAI|AZURE_OPENAI|ANTHROPIC|CLAUDE|GEMINI|GOOGLE_AI|GOOGLE_GENERATIVE_AI|MISTRAL|COHERE|GROQ|HUGGINGFACE|HF|TOGETHER|PERPLEXITY|DEEPSEEK|XAI|AMANAH_AI|AI)_(API_)?(KEY|TOKEN|SECRET)$' || true)
    for v in AMANAH_DEPLOYMENT_ENV NEXT_PUBLIC_AMANAH_ENVIRONMENT; do
      if [[ "${!v:-}" == "staging" ]]; then fail "$v=staging is not allowed in production"; fi
    done
  fi

  # T-2 (Owner 01.12.2026): keine KI-Verarbeitung von Kundendaten in Produktion.
  if [[ -n "${OPENAI_API_KEY:-}" ]]; then
    fail "OPENAI_API_KEY must not be set in production (no AI processing, value not logged)"
  else
    pass "OPENAI_API_KEY empty"
  fi

  if grep -qE 'sk-[a-zA-Z0-9]{20,}' "$ENV_FILE" 2>/dev/null; then
    echo "⚠ OpenAI key pattern detected in $ENV_FILE — ensure file is gitignored"
  fi
fi

echo
if [[ "${FAILED:-0}" -ne 0 ]]; then
  echo -e "${RED}Preflight failed.${NC}"
  exit 1
fi

echo -e "${GREEN}Preflight passed.${NC} Ready for: docker compose -f $COMPOSE_FILE --env-file $ENV_FILE up -d --build"
