#!/usr/bin/env bash
# No tag, publisher access or upload. Exercise the release consumer using
# the receipt from this successful V5 run and inspect the resulting file.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_RUN_ATTEMPT:-} =~ ^[1-9][0-9]*$ ]]
receipt="${RUNNER_TEMP:?}/widget-v5-$GITHUB_RUN_ATTEMPT.txt"
printf '%s\n' "${WIDGET_INTEGRITY:?}" | cmp - "$receipt"
digest="$(sha256sum "$receipt")"
export WIDGET_V5_DIGEST="sha256:${digest%% *}"
bash ci/widget-browsers.sh --import tsx ci/widget-consumer.mjs --release
node --input-type=module <<'JS'
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkArchive, checkV5Receipt } from "./ci/check-widget-release.mjs";
const { RUNNER_TEMP, WIDGET_INTEGRITY, WIDGET_V5_DIGEST } = process.env;
const bytes = readFileSync(join(RUNNER_TEMP, "verified-widget", "verified-widget.tgz"));
checkArchive(bytes, WIDGET_INTEGRITY);
checkV5Receipt(WIDGET_INTEGRITY, WIDGET_V5_DIGEST);
console.log("PASS release consumer readback", WIDGET_V5_DIGEST, createHash("sha256").update(bytes).digest("hex"));
JS
