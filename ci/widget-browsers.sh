#!/usr/bin/env bash
# Use the cumulative suite's pinned engines and Node without installing
# system packages on the runner. Only the consumer writes a step output.
set -euo pipefail
options=()
if [[ "$1" == --import ]]; then
  options+=(--mount "type=bind,src=$GITHUB_OUTPUT,dst=/tmp/consumer-output"
            --env GITHUB_OUTPUT=/tmp/consumer-output)
fi
exec docker run --rm --init --shm-size=1g \
  --user "$(id -u):$(id -g)" --env HOME=/tmp --env CI --env GITHUB_ACTIONS \
  --mount "type=bind,src=$GITHUB_WORKSPACE,dst=$GITHUB_WORKSPACE,readonly" \
  --workdir "$GITHUB_WORKSPACE" "${options[@]}" \
  feedbackland:widget-browsers node "$@"
