#!/usr/bin/env bash
# Blocks files with sensitive names (env files, keys, dumps, credential exports).
# Modes: (default) every tracked file | --staged: staged additions/changes | --range <git log options>: files in those commits.
# Exceptions: .msc-secret-ausnahmen (versioned, with justification; format in COMMIT-SCHUTZ-ZUGANGSDATEN.md section 3).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
export GIT_CONFIG_COUNT="${GIT_CONFIG_COUNT:-1}"
export GIT_CONFIG_KEY_0="${GIT_CONFIG_KEY_0:-safe.directory}"
export GIT_CONFIG_VALUE_0="${GIT_CONFIG_VALUE_0:-*}"

info() { echo "[check-tracked-sensitive-files] $*"; }
fail=0
MODE="${1:---tracked}"

# A failing git command must stop the check (fail closed), so no process substitution here.
case "$MODE" in
  --tracked) RAW="$(git ls-files)" || { echo "ERROR: git ls-files failed" >&2; exit 2; } ;;
  --staged) RAW="$(git diff --cached --name-only --diff-filter=ACMR)" || { echo "ERROR: git diff failed" >&2; exit 2; } ;;
  --range)
    [[ -n "${2:-}" ]] || { echo "ERROR: --range needs git log options" >&2; exit 2; }
    # shellcheck disable=SC2086
    RAW="$(git log --name-only --diff-filter=ACMR --format= $2)" || { echo "ERROR: git log failed for range" >&2; exit 2; } ;;
  *) echo "ERROR: unknown mode: $MODE (use --tracked|--staged|--range <log-opts>)" >&2; exit 2 ;;
esac
mapfile -t FILES <<<"$RAW"

# Patterns from .msc-secret-ausnahmen: first column, shell glob relative to the repo root.
EXC=()
if [[ -f .msc-secret-ausnahmen ]]; then
  while read -r pat _; do
    [[ -z "$pat" || "$pat" == \#* ]] && continue
    EXC+=("$pat")
  done < .msc-secret-ausnahmen
fi

is_excepted() {
  local f="$1" p
  for p in "${EXC[@]}"; do
    # shellcheck disable=SC2254
    case "$f" in $p) return 0 ;; esac
  done
  return 1
}

is_allowed_example() {
  case "$1" in
    *.example|*.sample|*.template) return 0 ;;
  esac
  return 1
}

blocked_msg() {
  echo "BLOCKED sensitive path: $1 ($2)" >&2
  fail=1
}

for f in "${FILES[@]}"; do
  [[ -n "$f" ]] || continue
  base="$(basename "$f")"
  is_allowed_example "$f" && continue
  is_excepted "$f" && continue
  case "$base" in
    .env|.env.*) blocked_msg "$f" "env-file"; continue ;;
    *credential*.csv|*credentials*.csv) blocked_msg "$f" "credential-csv"; continue ;;
    *.pem|*.key|*.p12|*.pfx|*.jks|*.keystore) blocked_msg "$f" "key-material"; continue ;;
    id_rsa|id_ed25519|id_ecdsa) blocked_msg "$f" "ssh-key"; continue ;;
    *service-account*.json|*service_account*.json) blocked_msg "$f" "service-account"; continue ;;
    *.sql|*.sql.gz|*.dump|*.bak|*.backup) blocked_msg "$f" "dump-or-backup"; continue ;;
  esac
  case "$f" in
    backups/*) blocked_msg "$f" "backups-folder"; continue ;;
  esac
done

if [[ "$fail" -ne 0 ]]; then
  info "FAILED: unstage/remove the files. Harmless files need a reasoned entry in .msc-secret-ausnahmen (owner decision)."
  exit 1
fi
info "OK: no blocked sensitive filenames (${MODE#--}, ${#FILES[@]} files checked)"
