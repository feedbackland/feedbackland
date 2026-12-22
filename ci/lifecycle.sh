#!/usr/bin/env bash
# The baseline is the owner's reviewed server-release release-record.json.
# Without that record exercise the same migration but never emit a V3 pass.
set -euo pipefail
test "$SOURCE_COMMIT" = "$(git rev-parse HEAD)"
scratch="$(mktemp -d "$RUNNER_TEMP/lifecycle.XXXXXXXX")"
trap 'rm -rf "$scratch"' EXIT
base=$(docker image inspect --format '{{.Id}}' feedbackland:ci)
mode=rehearsal
record=deploy/releases/1.0.0-rc.1.json
version=1.0.0-rc.1
if [[ -f $record ]]; then
  image=ghcr.io/feedbackland/feedbackland
  digest=$(jq -er '.indexDigest' "$record")
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
  export DOCKER_CONFIG="$scratch/anonymous"
  mkdir -m700 "$DOCKER_CONFIG"
  test "$(oras resolve "$image:$version")" = "$digest"
  cosign verify --certificate-identity "https://github.com/feedbackland/feedbackland/.github/workflows/release.yml@refs/tags/v$version" \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com "$image@$digest" > "$scratch/verified.json"
  oras manifest fetch "$image@$digest" > "$scratch/remote.json"
  node ci/check-release-record.mjs "$version" "$record" "$scratch/remote.json"
  docker pull --platform linux/amd64 "$image@$digest"
  base="$(docker image inspect --format '{{.Id}}' "$image@$digest")"
  test "$base" = "$(jq -er '.children[]|select(.platform=="amd64")|.configDigest' "$record")"
  export BASELINE_COMMIT="$(jq -er .sourceCommit "$record")"
  export BASELINE_ARTIFACT="$(jq -er '.children[]|select(.platform=="amd64")|.artifactId' "$record")"
  mode=published
  unset DOCKER_CONFIG
fi
mkdir "$scratch/src"
git archive HEAD | tar -xf - -C "$scratch/src"
node ci/register-probe.mjs "$scratch/src"
docker buildx build --platform linux/amd64 --no-cache-filter build,runner \
  --build-arg SOURCE_COMMIT="$SOURCE_COMMIT" --load --tag feedbackland:v3-probe "$scratch/src"
probe=$(docker image inspect --format '{{.Id}}' feedbackland:v3-probe)
node --conditions=react-server --import tsx scripts/e2e/p13-cutover.ts "$base" "$probe" "$mode"
