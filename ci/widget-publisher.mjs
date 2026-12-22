// Read only the owner's local output of npm trust list feedbackland-react --json.
// npm omits validation status, expiry and the package's 2FA policy here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export function checkPublisher(input) {
  // npm 11 prints one JSON object per configuration. Fail closed on multiple
  // objects, empty output, or unexpected fields instead of selecting a match.
  const value = JSON.parse(input);
  const items = Array.isArray(value) ? value : [value];
  assert.equal(items.length, 1);
  const [{ id, permissions, ...config }] = items;
  assert(typeof id === "string" && id.trim());
  assert.deepEqual(config, {
    type: "github",
    repository: "feedbackland/feedbackland",
    file: "release-widget.yml",
    environment: "widget-release",
  });
  assert(Array.isArray(permissions));
  assert.deepEqual(permissions.toSorted(), [
    "createPackage",
    "createStagedPackage",
  ]);
}

if (import.meta.main) {
  try {
    assert.equal(process.argv.length, 2);
    checkPublisher(readFileSync(0, "utf8"));
    console.log(
      "Publisher fields match. Check status, expiry and publishing access in npm Settings.",
    );
  } catch {
    // Don't echo the private reply, configuration ID or raw npm errors.
    console.error(
      "Expected one matching publisher from npm trust list feedbackland-react --json.",
    );
    process.exitCode = 1;
  }
}
