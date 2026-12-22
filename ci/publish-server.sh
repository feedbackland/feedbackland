#!/usr/bin/env bash
# Only the server-release job on a verified push can enter this path.
set -euo pipefail
image=ghcr.io/feedbackland/feedbackland
children="$RUNNER_TEMP/children"
node ci/native-image.mjs compare "$children"
digest="sha256:$(sha256sum < "$children/index.json" | cut -d' ' -f1)"
test "$digest" = "$(jq -r .indexDigest "$children/release-record.json")"
for arch in amd64 arm64; do
  for manifest in $(jq -r '.manifests[].digest' "$children/$arch.json"); do
    test "$(oras resolve "$image@$manifest")" = "$manifest"
  done
done
# Upload by digest first. Expose a version tag only after signature verification.
node ci/release-source.mjs server publish
oras manifest push --media-type application/vnd.oci.image.index.v1+json \
  "$image@$digest" "$children/index.json"
test "$(oras resolve "$image@$digest")" = "$digest"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
oras cp --to-oci-layout "$image@$digest" "$scratch/oci"
node ci/release-layout.mjs distribution "$scratch/oci" "$(jq -er .version package.json)" "$children/release-record.json"
cosign sign --yes "$image@$digest"
cosign verify --certificate-identity "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/.github/workflows/release.yml@$GITHUB_REF" \
  --certificate-github-workflow-sha "$GITHUB_SHA" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  "$image@$digest" > "$children/signature.json"

oras repo tags "$image" > "$RUNNER_TEMP/previous-tags"
plan=$(node ci/release-source.mjs server tag)
mapfile -t tags < <(jq -r '.tags[]' <<<"$plan")
test "${#tags[@]}" -gt 0
oras tag "$image@$digest" "${tags[@]}"
for tag in "${tags[@]}"; do
  test "$(oras resolve "$image:$tag")" = "$digest"
done
if [[ $(jq -r .kind <<<"$plan") == stable || $(jq -r '.approval.action' <<<"$plan") == public ]]; then
  clean="$scratch/anonymous"
  mkdir "$clean"
  DOCKER_CONFIG="$clean" docker pull "$image:${tags[0]}"
  test "$(docker image inspect --format '{{.Id}}' "$image:${tags[0]}")" = "$(jq -r .configDigest "$children/amd64.json")"
fi
jq -n --argjson plan "$plan" --arg digest "$digest" '{plan:$plan,digest:$digest}' > "$children/published.json"
echo "Verified $image@$digest" >> "$GITHUB_STEP_SUMMARY"
