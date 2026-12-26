#!/usr/bin/env bash
# Cloud install/start helper for this consumer repo.
#
# Prefer the shared cloud-environment.sh when the agent-foundation checkout is
# on disk. repositoryDependencies widens the GitHub token; it does not clone
# that repo. A Gladiator-only machine therefore clones main and runs the
# shared cloud-environment entry point, which syncs this checkout.
set -euo pipefail

mode="${1:-}"
case "$mode" in
  install|start) ;;
  *)
    printf '[foundation] WARNING bad-mode code=bad-mode\n' >&2
    exit 2
    ;;
esac

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
export GIT_TERMINAL_PROMPT=0

if [ -f /agent/repos/agent-foundation/programming/scripts/cloud-environment.sh ]; then
  exec bash /agent/repos/agent-foundation/programming/scripts/cloud-environment.sh "$mode"
fi

tmp="$(mktemp -d)"
cleanup() {
  rm -rf "$tmp"
}
trap cleanup EXIT

if ! git clone --quiet --depth 1 --branch main --no-tags \
  https://github.com/sylvandor/agent-foundation.git \
  "$tmp/agent-foundation" >/dev/null 2>&1; then
  printf '[foundation] WARNING fetch-failed code=git-clone\n' >&2
  if [ -f "$ROOT/.cursor/rules/agent-foundation.mdc" ]; then
    printf '[foundation] WARNING kept-last-copy\n' >&2
  else
    printf '[foundation] WARNING no-synced-copy\n' >&2
  fi
  exit 0
fi

bash "$tmp/agent-foundation/programming/scripts/cloud-environment.sh" "$mode"
