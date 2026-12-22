#!/usr/bin/env bash
# Main pushes start CI and release preparation together. A tag may arrive later.
set -euo pipefail
case "${1:-server}" in
  server) node ci/server-release.mjs ;;
  widget) node ci/check-widget-release.mjs ;;
  *) exit 2 ;;
esac
for ((i=0; i<150; i++)); do
  state=$(gh run list --repo "$GITHUB_REPOSITORY" --workflow ci.yml \
    --event push --branch main --commit "$GITHUB_SHA" --limit 1 \
    --json status,conclusion --jq '.[0] | if .status=="completed" then .conclusion else "waiting" end')
  case "$state" in
    success) node ci/release-environment.mjs "${1:-server}"; exit 0 ;;
    waiting) sleep 30 ;;
    *) echo "Main acceptance did not pass ($state)." >&2; exit 1 ;;
  esac
done
echo "No successful main check found for this commit." >&2
exit 1
