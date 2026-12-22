#!/usr/bin/env bash
# Read back the public release without any credentials. Print only the verified
# Linux AMD64 configuration digest to stdout for the lifecycle harness.
set -euo pipefail
case "${1:?expected edge, baseline or stable}" in
  edge) version=1.0.0-rc.1 ;;
  baseline) version=1.0.0-rc.1 ;;
  stable)
    version=$(node -p "require('./package.json').version")
    [[ "$version" =~ ^1\.[0-9]+\.[0-9]+$ ]]
    ;;
  *) exit 2 ;;
esac
image=ghcr.io/feedbackland/feedbackland
record="deploy/releases/$version.json"
alias_tag=$version
git_tag="server-v$version"
if [[ $1 == edge ]]; then
  record=deploy/releases/pr10-edge.json
  alias_tag=edge
  source=$(jq -er .sourceCommit "$record")
  [[ $source =~ ^[0-9a-f]{40}$ ]]
  git_tag="server-pr10-edge-$source"
fi
digest=$(jq -er .indexDigest "$record")
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
export DOCKER_CONFIG="$scratch"
test "$(oras resolve "$image:$alias_tag")" = "$digest"
cosign verify --certificate-identity "https://github.com/feedbackland/feedbackland/.github/workflows/release.yml@refs/tags/$git_tag" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  "$image@$digest" > "$scratch/verified.json"
oras manifest fetch "$image@$digest" > "$scratch/index.json"
node ci/check-release-record.mjs "$version" "$record" "$scratch/index.json"
for arch in amd64 arm64; do
  child=$(jq -er --arg arch "$arch" '.children[]|select(.platform==$arch)|.childDigest' "$record")
  config=$(jq -er --arg arch "$arch" '.children[]|select(.platform==$arch)|.configDigest' "$record")
  test "$(oras manifest fetch "$image@$child" | jq -er .config.digest)" = "$config"
done
ref="$image@$digest"
if [[ $1 == stable ]]; then
  ref="$image:1"
  test "$(oras resolve "$ref")" = "$digest"
fi
docker pull --platform linux/amd64 "$ref" >&2
actual=$(docker image inspect --format '{{.Id}}' "$ref")
test "$actual" = "$(jq -er '.children[]|select(.platform=="amd64")|.configDigest' "$record")"
test "$(oras resolve "$image:$alias_tag")" = "$digest"
echo "$actual"
