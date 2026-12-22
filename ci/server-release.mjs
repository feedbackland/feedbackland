import assert from "node:assert/strict";

const repository = "feedbackland/feedbackland";
const versionPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-rc\.[1-9]\d*)?$/;

export function releasePlan({
  event,
  repo,
  ref,
  sha,
  checkout,
  version,
  main,
  source,
}) {
  assert.equal(event, "push");
  assert.equal(repo, repository);
  assert.match(sha, /^[0-9a-f]{40}$/);
  assert.equal(sha, checkout);
  assert(source === "main" || source === "pr10", "Unverified release source");
  const parsed = versionPattern.exec(version);
  assert(parsed, "Expected a stable version or numbered RC");
  if (source === "pr10") {
    assert.match(version, /^1\.0\.0(-rc\.[1-9]\d*)?$/);
    if (ref === "refs/tags/server-pr10-edge-" + sha) {
      assert.equal(version, "1.0.0-rc.1");
      return { kind: "edge", tags: ["edge"] };
    }
  }
  if (ref === "refs/heads/main") {
    assert.equal(source, "main");
    assert.equal(sha, main, "Superseded main push");
    return { kind: "edge", tags: ["edge"] };
  }
  assert.equal(
    ref,
    "refs/tags/server-v" + version,
    "Tag and package version must agree",
  );
  const [, major, minor, , rc] = parsed;
  if (rc) return { kind: "candidate", tags: [version] };
  return {
    kind: "stable",
    tags: [version, major + "." + minor, major, "latest"],
  };
}

export function checkTags(plan, existing) {
  if (plan.kind === "edge") return plan;
  const [version] = plan.tags;
  assert(
    !existing.includes(version),
    "Refusing to overwrite an immutable version",
  );
  if (plan.kind === "candidate") return plan;
  // An older maintenance line can still get a patch. Only advance aliases
  // for which this is the newest stable release.
  const active = new Set(plan.tags);
  const incoming = version.split(".").map(BigInt);
  for (const previous of existing) {
    const match = versionPattern.exec(previous);
    if (!match || match[4]) continue;
    const old = previous.split(".").map(BigInt);
    const index = old.findIndex((value, i) => value !== incoming[i]);
    if (old[index] > incoming[index]) {
      active.delete("latest");
      if (index >= 1) active.delete(plan.tags[2]);
      if (index >= 2) active.delete(plan.tags[1]);
    }
  }
  return { ...plan, tags: [...active] };
}
