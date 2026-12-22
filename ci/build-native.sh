#!/usr/bin/env bash
# Unprivileged build path shared by pull requests and the release workflow.
set -euo pipefail
case "$ARCH" in amd64|arm64) ;; *) exit 1 ;; esac
[[ "$SOURCE_COMMIT" =~ ^[0-9a-f]{40}$ ]]
docker buildx create --use --name native --driver docker-container
# A name is required for BuildKit to emit in-toto subjects, even for an
# OCI directory. There is deliberately no registry output here.
docker buildx build --platform "linux/$ARCH" --no-cache-filter build,runner \
  --build-arg SOURCE_COMMIT="$SOURCE_COMMIT" \
  --tag "ghcr.io/feedbackland/feedbackland:build-$SOURCE_COMMIT-$ARCH" \
  --provenance=mode=max --sbom=true \
  --output "type=oci,dest=$RUNNER_TEMP/oci,tar=false,compression=gzip" .
node ci/native-image.mjs inspect "$RUNNER_TEMP/oci" "$ARCH"
digest=$(node -p "require('./$ARCH.json').indexDigest")
test "$(oras resolve --oci-layout "$RUNNER_TEMP/oci:verified")" = "$digest"
oras cp --from-oci-layout --to-oci-layout "$RUNNER_TEMP/oci@$digest" "$RUNNER_TEMP/staged"
test "$(oras resolve --oci-layout "$RUNNER_TEMP/staged@$digest")" = "$digest"
