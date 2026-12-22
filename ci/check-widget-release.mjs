import assert from "node:assert/strict";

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
  if (source === "pr10") {
    assert.equal(server, "1.0.0");
    assert.equal(version, "3.0.0");
  }
  assert.match(
    server,
    /^1\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,
    "Release the stable server first",
  );
  assert.match(version, /^3\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.equal(ref, "refs/tags/feedbackland-react@" + version);
}
