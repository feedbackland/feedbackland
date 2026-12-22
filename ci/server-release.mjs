import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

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
  ancestor,
}) {
  assert.equal(event, "push");
  assert.equal(repo, repository);
  assert.match(sha, /^[0-9a-f]{40}$/);
  assert.equal(sha, checkout);
  assert(ancestor, "Release source must be in main history");
  const parsed = versionPattern.exec(version);
  assert(parsed, "Expected a stable version or numbered RC");
  if (ref === "refs/heads/main") {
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

if (import.meta.main) {
  const {
    GITHUB_EVENT_NAME: event,
    GITHUB_REPOSITORY: repo,
    GITHUB_SHA: sha,
    GITHUB_REF: ref,
  } = process.env;
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8" }).trim();
  const checkout = git("rev-parse", "HEAD");
  const main = git("rev-parse", "refs/remotes/origin/main");
  const version = JSON.parse(readFileSync("package.json", "utf8")).version;
  const ancestor = git("merge-base", checkout, main) === checkout;
  let plan = releasePlan({
    event,
    repo,
    ref,
    sha,
    checkout,
    version,
    main,
    ancestor,
  });
  if (plan.kind !== "edge")
    assert.equal(git("rev-parse", ref + "^{commit}"), checkout);
  if (process.argv[2]) {
    const existing = readFileSync(process.argv[2], "utf8").trim().split(/\s+/);
    plan = checkTags(plan, existing);
  }
  console.log(JSON.stringify(plan));
}
