#!/usr/bin/env bash
# Test only. The registry, disposable key, empty signing service configuration
# and loopback HTTP are confined to this job. Never called by a release.
set -Eeuo pipefail
trap 'echo "Registry rehearsal stopped on line $LINENO for $ARCH" >&2' ERR
[[ $ARCH == amd64 || $ARCH == arm64 ]]
umask 077
scratch=$(mktemp -d "${TMPDIR:-/tmp}/registry-check.XXXXXXXX")
container=
cleanup() {
  if [[ -n $container ]]; then docker stop --time 2 "$container" >/dev/null; fi
  if [[ -d "$scratch" && "$scratch" == "${TMPDIR:-/tmp}"/registry-check.???????? ]]; then
    find "$scratch" -depth -delete
  fi
}
trap cleanup EXIT
container=$(docker run --rm --detach --publish 127.0.0.1::5000 registry:3@sha256:5632e29d4a6e320ed59c1a137df0eb5180f5902d27f737f7ff0e337b5c4efa04)
host=$(docker inspect --format '{{json .NetworkSettings.Ports}}' "$container" | jq -er '
  .["5000/tcp"] | select(length == 1) | .[0] | .HostIp + ":" + .HostPort')
[[ $host =~ ^127\.0\.0\.1:[0-9]+$ ]]
curl --noproxy '*' --retry 8 --retry-all-errors --retry-delay 1 --max-time 5 --fail --silent --show-error "http://$host/v2/" > /dev/null
image="$host/feedbackland/test"
export DOCKER_CONFIG="$scratch/docker"
export NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost
mkdir "$DOCKER_CONFIG"
digest=$(jq -er .indexDigest "$ARCH.json")
[[ $digest =~ ^sha256:[0-9a-f]{64}$ ]]
echo "Copying $ARCH index by digest to the loopback registry"
oras cp --to-plain-http --from-oci-layout "$RUNNER_TEMP/staged@$digest" "$image" >/dev/null
observed=$(oras resolve --plain-http "$image@$digest")
echo "Resolved $observed, expected $digest"
test "$observed" = "$digest"
# An OCI 1.1 subject can create a referrers index automatically. Require its
# exact name and contents. A registry without tags may return NAME_UNKNOWN.
child=$(jq -er .childDigest "$ARCH.json")
[[ $child =~ ^sha256:[0-9a-f]{64}$ ]]
referrers="sha256-${child#sha256:}"
status=$(curl --silent --show-error --output "$scratch/tags" \
  --write-out '%{http_code}' "http://$host/v2/feedbackland/test/tags/list")
case $status in
  200)
    jq -e --arg ref "$referrers" '.name=="feedbackland/test" and
      (.tags==[] or .tags==null or .tags==[$ref])' "$scratch/tags" >/dev/null
    if jq -e '.tags | length > 0' "$scratch/tags" >/dev/null; then
      oras manifest fetch --plain-http "$image:$referrers" -o "$scratch/references"
      jq -e --slurpfile record "$ARCH.json" '
        .mediaType=="application/vnd.oci.image.index.v1+json" and
        ([.manifests[].digest] | sort) == ([$record[0].manifests[1:][].digest] | sort)
      ' "$scratch/references" >/dev/null
      echo "Verified the OCI referrers index for $child"
    fi ;;
  404) jq -e '[.errors[].code]==["NAME_UNKNOWN"]' "$scratch/tags" >/dev/null ;;
  *) echo "Unexpected registry status $status" >&2; exit 1 ;;
esac

export COSIGN_PASSWORD=
cosign generate-key-pair --output-key-prefix "$scratch/signer"
cosign signing-config create --out "$scratch/test.json"
cosign sign --yes --key "$scratch/signer.key" --signing-config "$scratch/test.json" --allow-http-registry "$image@$digest"
verify() {
  cosign verify --key "$scratch/signer.pub" --rekor-threshold=0 --timestamp-threshold=0 \
    --allow-http-registry "$image@$1" > "$scratch/verified.json"
}
verify "$digest"
if verify "$child" 2>"$scratch/unsigned.log"; then
  echo 'A signature on the index must not validate the unsigned child' >&2
  exit 1
fi
oras tag --plain-http "$image@$digest" rehearsal
test "$(oras resolve --plain-http "$image:rehearsal")" = "$digest"
tags=$(oras repo tags --plain-http "$image")
grep -Fxq rehearsal <<<"$tags"
if grep -Fxq latest <<<"$tags"; then exit 1; fi
oras cp --from-plain-http --to-oci-layout "$image@$digest" "$scratch/pulled" >/dev/null
node ci/release-layout.mjs native "$scratch/pulled" "$(jq -er .version package.json)" "$ARCH.json"
echo "Verified temporary registry readback for $ARCH ($digest). No public signature."
