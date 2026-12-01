#!/usr/bin/env bash
# Blocks files with sensitive names (env files, keys, dumps, credential exports).
#   (default) --tracked        every tracked file
#   --staged                   staged additions/changes (not deletions)
#   --range <git log options>  files in those commits, merge commits included (-m)
# Exceptions: .msc-secret-ausnahmen, read from the BASE state (HEAD for --staged/--tracked, the parent of the oldest
# new commit for --range, or $MSC_EXCEPTIONS_REF), never from the commit under review. Only when the base has no such
# file at all (first introduction) the file of the checked state is used, with a notice.
# Paths are read NUL-separated, so umlauts and special characters cannot hide a name. Upper/lower case is ignored.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
export GIT_CONFIG_COUNT="${GIT_CONFIG_COUNT:-1}"
export GIT_CONFIG_KEY_0="${GIT_CONFIG_KEY_0:-safe.directory}"
export GIT_CONFIG_VALUE_0="${GIT_CONFIG_VALUE_0:-*}"
shopt -s nocasematch

info() { echo "[check-tracked-sensitive-files] $*"; }
die() { echo "ERROR: $*" >&2; exit 2; }
fail=0
MODE="${1:---tracked}"
G=(git -c core.quotePath=false)

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

# A failing git command must stop the check (fail closed): output goes to a file first.
EXC_REF="${MSC_EXCEPTIONS_REF:-}"
case "$MODE" in
  --tracked) "${G[@]}" ls-files -z >"$TMP" || die "git ls-files failed"; : "${EXC_REF:=HEAD}" ;;
  --staged) "${G[@]}" diff --cached --name-only --diff-filter=d -z >"$TMP" || die "git diff failed"; : "${EXC_REF:=HEAD}" ;;
  --range)
    [[ -n "${2:-}" ]] || die "--range needs git log options"
    # shellcheck disable=SC2086
    "${G[@]}" log -m -z --name-only --diff-filter=d --format= $2 >"$TMP" || die "git log failed for range"
    if [[ -z "$EXC_REF" ]]; then
      # shellcheck disable=SC2086
      mapfile -t REVS < <("${G[@]}" rev-list --reverse $2) || die "git rev-list failed"
      if [[ "${#REVS[@]}" -gt 0 ]]; then
        EXC_REF="$("${G[@]}" rev-parse --verify -q "${REVS[0]}^" || true)"
      fi
    fi ;;
  *) die "unknown mode: $MODE (use --tracked|--staged|--range <log-opts>)" ;;
esac
mapfile -d '' -t RAWFILES <"$TMP"

# Exceptions: first column of each line = glob relative to the repo root; "*" does not cross "/".
glob_to_regex() {
  local g="$1" out="^" c i
  for ((i = 0; i < ${#g}; i++)); do
    c="${g:i:1}"
    case "$c" in
      '*') out+='[^/]*' ;;
      '?') out+='[^/]' ;;
      '['|']') out+="$c" ;;
      '.'|'+'|'('|')'|'{'|'}'|'|'|'^'|'$'|'\') out+="\\$c" ;;
      *) out+="$c" ;;
    esac
  done
  printf '%s$' "$out"
}

EXC_TEXT=""
if [[ -n "$EXC_REF" ]] && EXC_TEXT="$(git show "$EXC_REF:.msc-secret-ausnahmen" 2>/dev/null)"; then
  :
elif [[ -f .msc-secret-ausnahmen ]]; then
  EXC_TEXT="$(cat .msc-secret-ausnahmen)"
  info "notice: the base state has no .msc-secret-ausnahmen; using the file of the checked state (first introduction only)"
else
  EXC_TEXT=""
fi
EXC=()
while IFS= read -r line || [[ -n "$line" ]]; do
  pat="${line%%[[:space:]]*}"
  [[ -z "$pat" || "$pat" == \#* ]] && continue
  if [[ "$pat" != */* || "$pat" == "*" || "$pat" == "**" ]]; then
    die "exception pattern too broad (needs a directory part and no bare wildcard): $pat"
  fi
  EXC+=("$(glob_to_regex "$pat")")
done <<<"$EXC_TEXT"

is_excepted() {
  local r
  for r in "${EXC[@]}"; do
    [[ "$1" =~ $r ]] && return 0
  done
  return 1
}

# Echoes a reason when the file NAME (not the content) is sensitive.
classify() {
  local f="$1" base="${1##*/}"
  case "$base" in
    .env|.env.*|.env-*|.env_*|*.env|*.env.*|env.local|env.*.local|.envrc) echo "env-file"; return ;;
    *credential*.csv|*credential*.json|*secrets*.json|*secret*.txt) echo "credential-file"; return ;;
    *.pem|*.key|*.p12|*.pfx|*.jks|*.keystore|*.ppk|*.p8|*.kdbx) echo "key-material"; return ;;
    id_rsa|id_dsa|id_ed25519|id_ecdsa) echo "ssh-key"; return ;;
    .npmrc|.netrc|.pgpass|.htpasswd) echo "credential-config"; return ;;
    *service-account*.json|*service_account*.json) echo "service-account"; return ;;
    *.sql|*.sql.gz|*.sql.zip|*.sql.bz2|*.dump|*.bak|*.backup|*.backup.*|*.sqlite|*.sqlite3|*.tfstate) echo "dump-or-backup"; return ;;
  esac
  case "$f" in backups/*|*/backups/*) echo "backups-folder"; return ;; esac
}

check_file() {
  local f="$1" base="${1##*/}" stripped reason
  case "$base" in
    *.example|*.sample|*.template)
      # A template is only free when it is the template of an env file. A template of a key or dump stays blocked.
      stripped="${f%.*}"
      reason="$(classify "$stripped")"
      if [[ -z "$reason" || "$reason" == "env-file" ]]; then return 0; fi
      ;;
    *) reason="$(classify "$f")" ;;
  esac
  [[ -n "$reason" ]] || return 0
  is_excepted "$f" && return 0
  echo "BLOCKED sensitive path: $f ($reason)" >&2
  fail=1
}

count=0
changed_security=()
for f in "${RAWFILES[@]}"; do
  [[ -n "$f" ]] || continue
  count=$((count + 1))
  case "$f" in
    .msc-secret-ausnahmen|.gitleaksignore|.gitleaks.toml|.githooks/*|scripts/security/*) changed_security+=("$f") ;;
  esac

  check_file "$f"
done

if [[ "$MODE" != "--tracked" && "${#changed_security[@]}" -gt 0 ]]; then
  mapfile -t UNIQ < <(printf '%s\n' "${changed_security[@]}" | { declare -A s; while IFS= read -r x; do s[$x]=1; done; printf '%s\n' "${!s[@]}"; })
  info "NOTICE: security configuration changed (${UNIQ[*]}): needs owner review; exceptions apply only from the base state"
fi

if [[ "$fail" -ne 0 ]]; then
  info "FAILED: unstage/remove the files. Harmless files need a reasoned entry in .msc-secret-ausnahmen (owner decision, committed first)."
  exit 1
fi
info "OK: no blocked sensitive filenames (${MODE#--}, ${count} files checked)"
