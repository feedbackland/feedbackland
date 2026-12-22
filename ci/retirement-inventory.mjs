// Read-only npm checks. Pre-3 versions are immutable. Re-review the entire
// inventory before accepting any change to this pin, including a new release.
import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { legacyIntegrity, v5Receipt } from "./check-widget-release.mjs";

const name = "feedbackland-react";
const registry = "https://registry.npmjs.org/" + name;
const digest =
  "df60a3dd4c095f8160679173a70f7b3ca2e079afc09136221eb6793e668bcf29";
export const retirementNotice =
  "The hosted Feedbackland service has shut down. Self-host your board and upgrade to feedbackland-react@3: https://github.com/feedbackland/feedbackland";

export function inventory(pack, releasedIntegrity) {
  assert.equal(pack.name, name);
  const versions = pack.versions;
  const legacy = [],
    clients = [];
  for (const [version, item] of Object.entries(versions)) {
    assert.equal(item.name, name);
    assert.equal(item.version, version);
    assert.match(
      version,
      /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,
      "Review an unexpected version",
    );
    if (Number(version.split(".")[0]) < 3) {
      const { integrity } = item.dist;
      v5Receipt(integrity);
      legacy.push(version + " " + integrity + "\n");
      if (version.startsWith("2.")) clients.push({ version, integrity });
      if (releasedIntegrity !== undefined)
        assert.equal(
          item.deprecated,
          retirementNotice,
          "Review legacy notice at " + version,
        );
    } else if (releasedIntegrity !== undefined) {
      assert(!item.deprecated, "Unexpected deprecation at " + version);
    }
  }
  assert.equal(
    hash("sha256", legacy.sort().join("")),
    digest,
    "Review changes to the complete pre-3 inventory",
  );
  assert.equal(legacy.length, 188);
  assert.equal(clients.length, 25);
  assert.equal(versions["2.12.1"].dist.integrity, legacyIntegrity);
  if (releasedIntegrity !== undefined) {
    v5Receipt(releasedIntegrity);
    assert.equal(
      versions["3.0.0"]?.dist.integrity,
      releasedIntegrity,
      "Expected published 3.0.0 archive",
    );
    const latest = pack["dist-tags"]?.latest;
    assert(
      Object.hasOwn(versions, latest) && Number(latest.split(".")[0]) >= 3,
      "Expected a current self-hosted latest tag",
    );
  }
  return clients;
}

function download(url, limit) {
  return execFileSync(
    "curl",
    [
      "-q",
      "--silent",
      "--show-error",
      "--fail",
      "--proto",
      "=https",
      "--retry",
      "2",
      "--max-time",
      "30",
      "--max-filesize",
      String(limit),
      url,
    ],
    { maxBuffer: limit, timeout: 100000 },
  );
}

export function* legacyArchives(
  releasedIntegrity,
  { rootUrlOnly = false } = {},
) {
  const pack = JSON.parse(download(registry, 8 * 1024 * 1024));
  const clients = inventory(pack, releasedIntegrity);
  // Construct the exact registry URL. Never follow a location from the metadata.
  for (const row of clients) {
    if (rootUrlOnly && Number(row.version.split(".")[1]) < 11) continue;
    yield {
      ...row,
      bytes: download(
        registry + "/-/feedbackland-react-" + row.version + ".tgz",
        2 * 1024 * 1024,
      ),
    };
  }
}
