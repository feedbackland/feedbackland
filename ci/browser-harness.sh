#!/usr/bin/env bash
# Only for disposable Linux Actions runners. The tests manage sibling
# containers and connect to their published loopback ports. Do not mount
# the host Docker socket for the independent widget consumer tests.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_WORKSPACE:?} == "$PWD" ]]
workspace="type=bind,src=$GITHUB_WORKSPACE,dst=$GITHUB_WORKSPACE"
options=()
case "${1:-}" in
  dev)
    [[ $# == 1 ]]
    # Next development writes its own cache to the checkout.
    node_args=(--import tsx scripts/e2e/dev-smoke.ts)
    ;;
  cutover)
    [[ $# == 3 || $# == 4 ]]
    [[ $2 =~ ^sha256:[0-9a-f]{64}$ && $3 =~ ^sha256:[0-9a-f]{64}$ ]]
    workspace+=,readonly
    options+=(--env SOURCE_COMMIT)
    if [[ $# == 4 ]]; then
      [[ $4 == rehearsal || $4 == published ]]
      if [[ $4 == published ]]; then
        options+=(--env BASELINE_COMMIT --env BASELINE_ARTIFACT)
      fi
    fi
    node_args=(--conditions=react-server --import tsx scripts/e2e/p13-cutover.ts "${@:2}")
    ;;
  targets)
    [[ $# == 1 ]]
    workspace+=,readonly
    options+=(--env SOURCE_COMMIT --env TEST_WIDGET_MIGRATION
      --mount "type=bind,src=$RUNNER_TEMP/target-widget-host,dst=/tmp/target-widget-host,readonly")
    node_args=(--conditions=react-server --import tsx scripts/e2e/target-installations.ts /tmp/target-widget-host)
    ;;
  *) exit 2 ;;
esac
socket_gid="$(stat -Lc '%g' /var/run/docker.sock)"
exec docker run --pull=never --rm --init --network host --shm-size=1g \
  --user "$(id -u):$(id -g)" --group-add "$socket_gid" \
  --mount "$workspace" --workdir "$GITHUB_WORKSPACE" \
  --mount type=bind,src=/var/run/docker.sock,dst=/var/run/docker.sock \
  --env HOME=/tmp --env CI --env GITHUB_ACTIONS --env NEXT_TELEMETRY_DISABLED=1 \
  "${options[@]}" feedbackland:docker-browsers node "${node_args[@]}"
