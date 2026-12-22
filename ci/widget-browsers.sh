#!/usr/bin/env bash
# Use the cumulative suite's pinned engines and Node without installing
# system packages on the runner. Only the consumer writes a step output.
set -euo pipefail
options=()
if [[ "$1" == --import ]]; then
  options+=(--mount "type=bind,src=$GITHUB_OUTPUT,dst=/tmp/consumer-output"
            --env GITHUB_OUTPUT=/tmp/consumer-output)
  if [[ ${4:-} == --release ]]; then
    [[ $# == 4 && $2 == tsx && $3 == ci/widget-consumer.mjs ]]
    [[ ${GITHUB_ACTIONS:-} == true && ${WIDGET_V5_DIGEST:-} =~ ^sha256:[0-9a-f]{64}$ ]]
    # Keep the verified package outside the read-only checkout. Never reuse
    # an existing directory or pass publication credentials to the consumer.
    mkdir -m 700 -- "${RUNNER_TEMP:?}/verified-widget"
    options+=(--mount "type=bind,src=$RUNNER_TEMP/verified-widget,dst=/tmp/verified-widget"
              --env WIDGET_V5_DIGEST --env WIDGET_OUTPUT_DIR=/tmp/verified-widget)
  fi
fi
exec docker run --rm --init --shm-size=1g \
  --user "$(id -u):$(id -g)" --env HOME=/tmp --env CI --env GITHUB_ACTIONS \
  --mount "type=bind,src=$GITHUB_WORKSPACE,dst=$GITHUB_WORKSPACE,readonly" \
  --workdir "$GITHUB_WORKSPACE" "${options[@]}" \
  feedbackland:widget-browsers node "$@"
