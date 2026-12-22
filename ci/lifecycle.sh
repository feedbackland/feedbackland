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
  base=$(bash ci/verify-published.sh baseline)
  export BASELINE_COMMIT="$(jq -er .sourceCommit "$record")"
  export BASELINE_ARTIFACT="$(jq -er '.children[]|select(.platform=="amd64")|.artifactId' "$record")"
  mode=published
else
  test "$(node -p "require('./package.json').version")" = "$version" || { echo "A recorded rc.1 is required for subsequent versions." >&2; exit 1; }
fi
mkdir "$scratch/src"
git archive HEAD | tar -xf - -C "$scratch/src"
node ci/register-probe.mjs "$scratch/src"
docker buildx build --platform linux/amd64 --no-cache-filter build,runner \
  --build-arg SOURCE_COMMIT="$SOURCE_COMMIT" --load --tag feedbackland:v3-probe "$scratch/src"
probe=$(docker image inspect --format '{{.Id}}' feedbackland:v3-probe)
if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  bash ci/browser-harness.sh cutover "$base" "$probe" "$mode"
else
  node --conditions=react-server --import tsx scripts/e2e/p13-cutover.ts "$base" "$probe" "$mode"
fi
