#!/usr/bin/env bash
# Only the server-release job on a verified push can enter this path.
set -euo pipefail
plan=$(node ci/server-release.mjs)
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
oras manifest push --media-type application/vnd.oci.image.index.v1+json \
  "$image@$digest" "$children/index.json"
test "$(oras resolve "$image@$digest")" = "$digest"
cosign sign --yes "$image@$digest"
cosign verify --certificate-identity "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/.github/workflows/release.yml@$GITHUB_REF" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  "$image@$digest" > "$children/signature.json"

if [[ $(jq -r .kind <<<"$plan") != edge ]]; then
  oras repo tags "$image" > "$RUNNER_TEMP/previous-tags"
  plan=$(node ci/server-release.mjs "$RUNNER_TEMP/previous-tags")
fi
mapfile -t tags < <(jq -r '.tags[]' <<<"$plan")
test "${#tags[@]}" -gt 0
oras tag "$image@$digest" "${tags[@]}"
for tag in "${tags[@]}"; do
  test "$(oras resolve "$image:$tag")" = "$digest"
done
if [[ $(jq -r .kind <<<"$plan") == stable ]]; then
  clean=$(mktemp -d)
  DOCKER_CONFIG="$clean" docker pull "$image:${tags[0]}"
  test "$(docker image inspect --format '{{.Id}}' "$image:${tags[0]}")" = "$(jq -r .configDigest "$children/amd64.json")"
fi
jq -n --argjson plan "$plan" --arg digest "$digest" '{plan:$plan,digest:$digest}' > "$children/published.json"
echo "Verified $image@$digest" >> "$GITHUB_STEP_SUMMARY"
