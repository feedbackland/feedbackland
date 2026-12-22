import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const legacyIntegrity =
  "sha512-2szOtWnGigMQr3bjeDA+hGKU5JADQL5LF0Nux210cjKUmrbwMvR7Qn3J80On6pstGI9UekXCpaFwx+MGRa6wTw==";

// During the pre-merge release the default branch still explains the hosted
// widget. Keep every version's public instructions with the corresponding tag.
export function checkWidgetLinks(pkg, version) {
  const repo = "https://github.com/feedbackland/feedbackland";
  assert.match(version, /^3\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.equal(pkg.name, "feedbackland-react");
  assert.equal(pkg.version, version);
  assert.equal(
    pkg.homepage,
    repo +
      "/blob/feedbackland-react@" +
      version +
      "/feedbackland-react/README.md",
  );
  assert.equal(pkg.bugs?.url, repo + "/issues");
  assert.deepEqual(pkg.repository, {
    type: "git",
    url: "git+" + repo + ".git",
    directory: "feedbackland-react",
  });
}

// Upload just this one line as an uncompressed Actions artifact. Its GitHub
// SHA-256 can be checked without unpacking or executing anything from a PR.
export function v5Receipt(integrity) {
  assert.match(integrity, /^sha512-[A-Za-z0-9+/]{85}[AQgw]==$/);
  return integrity + "\n";
}

export function checkV5Receipt(integrity, expected) {
  const digest =
    "sha256:" + createHash("sha256").update(v5Receipt(integrity)).digest("hex");
  assert.equal(digest, expected, "Widget was not the archive accepted by V5");
}

export function checkArchive(bytes, expected) {
  const actual =
    "sha512-" + createHash("sha512").update(bytes).digest("base64");
  assert.equal(actual, expected, "Widget archive integrity mismatch");
}

export function checkWidget({
  repo,
  event,
  ref,
  sha,
  head,
  source,
  version,
  server,
}) {
  assert.equal(repo, "feedbackland/feedbackland");
  assert.equal(event, "push");
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.equal(head, sha);
  assert(source === "main" || source === "pr10", "Unverified release source");
  assert.match(
    server,
    /^1\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,
    "Release the stable server first",
  );
  if (source === "pr10") {
    assert.equal(server, "1.0.0");
    assert.equal(version, "3.0.0");
  }
  assert.match(version, /^3\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.equal(ref, "refs/tags/feedbackland-react@" + version);
}
