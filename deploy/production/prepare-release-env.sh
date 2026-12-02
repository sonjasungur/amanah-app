#!/usr/bin/env bash
# Prepares the env file for the production release WITHOUT using it. The active .env.production and
# the running app stay untouched. Prints variable names only. Refuses to replace an existing data
# key: once used, losing it means losing data.
#
#   prepare-release-env.sh [https://public-base-url]
set -euo pipefail
BASE="${BASE:-/opt/amanah-prod}"
OUT_DIR="$BASE/release"
NEXT="$OUT_DIR/.env.production.next"
KID="${KID:-prod1}"
URL="${1:-}"
[ -z "$URL" ] || [[ "$URL" =~ ^https://[a-z0-9.-]+$ ]] || { echo "Abgelehnt: Adresse muss https://host sein." >&2; exit 1; }
umask 077
mkdir -p "$OUT_DIR"
source "$BASE/backup.env"
[ -n "${BACKUP_AGE_RECIPIENTS:-}" ] || { echo "Kein Backup-Empfaenger." >&2; exit 1; }

if [ -f "$NEXT" ]; then
  echo "Vorhanden, Schluessel bleibt: $NEXT"
else
  key="$(openssl rand -base64 32)"
  args=(); for r in $BACKUP_AGE_RECIPIENTS; do args+=(-r "$r"); done
  # A copy of the key only the owner can read: backups of encrypted data are useless without it.
  printf '%s:%s\n' "$KID" "$key" | "$BASE/bin/age" "${args[@]}" > "$OUT_DIR/data-key-$KID.age"
  [ "$(head -c 21 "$OUT_DIR/data-key-$KID.age")" = "age-encryption.org/v1" ] || { rm -f "$OUT_DIR/data-key-$KID.age"; echo "Schluesselkopie fehlgeschlagen." >&2; exit 1; }
  grep -vE '^(AMANAH_DATA_KEYS|AMANAH_DATA_KEY_ACTIVE|AMANAH_DATA_ENCRYPTION|AMANAH_AI_ENABLED|NEXT_PUBLIC_AMANAH_AI_ENABLED|AMANAH_PUBLIC_BASE_URL)=' "$BASE/.env.production" > "$NEXT.tmp"
  { printf 'AMANAH_DATA_KEYS=%s:%s\n' "$KID" "$key"
    printf 'AMANAH_DATA_KEY_ACTIVE=%s\nAMANAH_DATA_ENCRYPTION=required\nAMANAH_AI_ENABLED=false\nNEXT_PUBLIC_AMANAH_AI_ENABLED=false\nAMANAH_PUBLIC_BASE_URL=\n' "$KID"; } >> "$NEXT.tmp"
  unset key
  mv "$NEXT.tmp" "$NEXT"
  echo "Erstellt: $NEXT und $OUT_DIR/data-key-$KID.age"
fi
if [ -n "$URL" ]; then
  grep -v '^AMANAH_PUBLIC_BASE_URL=' "$NEXT" > "$NEXT.tmp"; echo "AMANAH_PUBLIC_BASE_URL=$URL" >> "$NEXT.tmp"; mv "$NEXT.tmp" "$NEXT"
fi
grep -q '^AMANAH_PUBLIC_BASE_URL=.' "$NEXT" && echo "OK   AMANAH_PUBLIC_BASE_URL gesetzt" || echo "OFFEN AMANAH_PUBLIC_BASE_URL: Domain fehlt"
for v in AMANAH_DATA_KEYS AMANAH_DATA_KEY_ACTIVE AMANAH_DATA_ENCRYPTION; do grep -q "^$v=." "$NEXT" && echo "OK   $v gesetzt" || echo "FAIL $v fehlt"; done
grep -qx 'AMANAH_AI_ENABLED=false' "$NEXT" && echo "OK   AMANAH_AI_ENABLED=false" || echo "FAIL AMANAH_AI_ENABLED"
# T-2: no AI processing in production — every AI switch off, no AI key, no embedding/retrieval by AI (values never shown).
for v in AI_ENABLED NEXT_PUBLIC_AMANAH_AI_ENABLED; do
  val="$(grep -m1 "^$v=" "$NEXT" | cut -d= -f2- | tr -d "\"'" || true)"
  case "$val" in ""|false|0|off|no) echo "OK   $v aus" ;; *) echo "FAIL $v muss false sein (T-2)" ;; esac
done
for v in AMANAH_AI_PROVIDER AI_PROVIDER; do
  val="$(grep -m1 "^$v=" "$NEXT" | cut -d= -f2- | tr -d "\"'" || true)"
  case "$val" in ""|rules|none|disabled|off) echo "OK   $v=${val:-leer}" ;; *) echo "FAIL $v nicht erlaubt (T-2)" ;; esac
done
val="$(grep -m1 '^AMANAH_EMBEDDING_PROVIDER=' "$NEXT" | cut -d= -f2- | tr -d "\"'" || true)"
case "$val" in ""|none|disabled|off) echo "OK   AMANAH_EMBEDDING_PROVIDER aus" ;; *) echo "FAIL AMANAH_EMBEDDING_PROVIDER (T-2)" ;; esac
val="$(grep -m1 '^AMANAH_KNOWLEDGE_RETRIEVAL=' "$NEXT" | cut -d= -f2- | tr -d "\"'" || true)"
case "$val" in ""|keyword) echo "OK   AMANAH_KNOWLEDGE_RETRIEVAL=keyword" ;; *) echo "FAIL AMANAH_KNOWLEDGE_RETRIEVAL (T-2)" ;; esac
if grep -qE '^(OPENAI|AZURE_OPENAI|ANTHROPIC|CLAUDE|GEMINI|GOOGLE_AI|GOOGLE_GENERATIVE_AI|MISTRAL|COHERE|GROQ|HUGGINGFACE|HF|TOGETHER|PERPLEXITY|DEEPSEEK|XAI|AMANAH_AI|AI)_(API_)?(KEY|TOKEN|SECRET)=.' "$NEXT"; then
  echo "FAIL KI-Schluessel gesetzt (T-2, Wert nicht angezeigt)"
else
  echo "OK   kein KI-Schluessel"
fi
for v in AMANAH_DEPLOYMENT_ENV NEXT_PUBLIC_AMANAH_ENVIRONMENT; do
  if grep -qE "^$v=[\"']?staging" "$NEXT"; then echo "FAIL $v=staging in der Produktion"; fi
done
# Fable Nachpruefung 1: a FAIL line must also fail the command.
FAILS=0
for v in AMANAH_DATA_KEYS AMANAH_DATA_KEY_ACTIVE AMANAH_DATA_ENCRYPTION; do grep -q "^$v=." "$NEXT" || FAILS=$((FAILS + 1)); done
grep -qx 'AMANAH_AI_ENABLED=false' "$NEXT" || FAILS=$((FAILS + 1))
if grep -qE '^(OPENAI|AZURE_OPENAI|ANTHROPIC|CLAUDE|GEMINI|GOOGLE_AI|GOOGLE_GENERATIVE_AI|MISTRAL|COHERE|GROQ|HUGGINGFACE|HF|TOGETHER|PERPLEXITY|DEEPSEEK|XAI|AMANAH_AI|AI)_(API_)?(KEY|TOKEN|SECRET)=.' "$NEXT"; then FAILS=$((FAILS + 1)); fi
for v in AI_ENABLED NEXT_PUBLIC_AMANAH_AI_ENABLED; do
  val="$(grep -m1 "^$v=" "$NEXT" | cut -d= -f2- | tr -d "\"'" || true)"
  case "$val" in ""|false|0|off|no) ;; *) FAILS=$((FAILS + 1)) ;; esac
done
for v in AMANAH_AI_PROVIDER AI_PROVIDER; do
  val="$(grep -m1 "^$v=" "$NEXT" | cut -d= -f2- | tr -d "\"'" || true)"
  case "$val" in ""|rules|none|disabled|off) ;; *) FAILS=$((FAILS + 1)) ;; esac
done
if grep -qE "^(AMANAH_DEPLOYMENT_ENV|NEXT_PUBLIC_AMANAH_ENVIRONMENT)=[\"']?staging" "$NEXT"; then FAILS=$((FAILS + 1)); fi
[ "$FAILS" -eq 0 ] || { echo "FAIL $FAILS Pruefung(en) nicht bestanden"; exit 1; }
