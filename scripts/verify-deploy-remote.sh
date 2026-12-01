#!/usr/bin/env bash
# Refuses a deployment unless a fetch remote points to the production GitHub repository.
# The repository is identified by the SHA-256 fingerprint of its canonical form "github.com/<owner>/<repo>"
# (lower case, without .git), so that no personal account name appears in the code (Fable finding M).
# Accepted URL forms: https://github.com/<owner>/<repo>[.git] and git@github.com:<owner>/<repo>[.git].
#   --print-remote   print only the name of the verified remote (for: git pull --ff-only "$(... --print-remote)" main)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

EXPECTED_REPO_SHA256="05bd0b0dceaeb29044785ad69442a4dab4efec4794d6b93a80b062fa45f2ae70"
PRINT_REMOTE=0
[[ "${1:-}" == "--print-remote" ]] && PRINT_REMOTE=1

# Canonical form, or empty for any URL that is not one of the two accepted GitHub forms.
canonical_repo() {
  local url="$1" path
  case "$url" in
    https://github.com/*) path="${url#https://github.com/}" ;;
    git@github.com:*) path="${url#git@github.com:}" ;;
    *) return 0 ;;
  esac
  path="${path%.git}"
  [[ "$path" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || return 0
  printf 'github.com/%s' "${path,,}"
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    printf '%s' "$1" | sha256sum | cut -d' ' -f1
  else
    printf '%s' "$1" | shasum -a 256 | cut -d' ' -f1
  fi
}

if ! command -v git >/dev/null 2>&1; then
  echo "git is required for remote verification." >&2
  exit 1
fi

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Not inside a git repository. Deployment remote check aborted." >&2
  exit 1
fi

selected_remote=""
selected_url=""

while IFS=$'\t' read -r remote url; do
  repo="$(canonical_repo "$url")"
  [[ -n "$repo" ]] || continue
  if [[ "$(sha256_of "$repo")" == "$EXPECTED_REPO_SHA256" ]]; then
    selected_remote="$remote"
    selected_url="$url" # kept for scripts, not printed (Fable N10)
    break
  fi
done < <(git remote -v | awk '$3=="(fetch)"{print $1 "\t" $2}')

if [[ -z "$selected_remote" ]]; then
  echo "No GitHub production remote found." >&2
  echo "Expected repository: the registered production repository on github.com (fingerprint ${EXPECTED_REPO_SHA256:0:12}…)" >&2
  echo "Refusing deployment from unknown or outdated remote." >&2
  exit 1
fi

if [[ "$PRINT_REMOTE" -eq 1 ]]; then
  printf '%s\n' "$selected_remote"
  exit 0
fi

current_commit="$(git rev-parse HEAD)"
current_branch="$(git rev-parse --abbrev-ref HEAD)"

echo "Verified deploy remote: ${selected_remote}"
echo "Verified deploy URL: matches the registered fingerprint (${EXPECTED_REPO_SHA256:0:12}…)"
echo "Current branch: ${current_branch}"
echo "Current commit: ${current_commit}"
