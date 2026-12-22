// Public fixture only. Never invoke a registry, credentials or signing service.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { checkTags, releasePlan } from "../../ci/server-release.mjs";

const sha = "a".repeat(40);
const push = {
  event: "push",
  repo: "feedbackland/feedbackland",
  sha,
  main: sha,
  checkout: sha,
  ref: "refs/heads/main",
  version: "1.0.0-rc.1",
  ancestor: true,
};
const tag = (version) => ({
  ...push,
  main: "b".repeat(40),
  ref: "refs/tags/v" + version,
  version,
});
const rc = releasePlan(tag("1.0.0-rc.1"));
const stable = releasePlan(tag("1.2.3"));
assert.deepEqual(releasePlan(push), { kind: "edge", tags: ["edge"] });
assert.deepEqual(rc, { kind: "candidate", tags: ["1.0.0-rc.1"] });
assert.deepEqual(stable, {
  kind: "stable",
  tags: ["1.2.3", "1.2", "1", "latest"],
});
for (const invalid of [
  { event: "pull_request" },
  { repo: "another/repository" },
  { checkout: "b".repeat(40) },
  { main: "b".repeat(40) },
  { ref: "refs/heads/feature" },
  { ref: "refs/tags/v1.0.0" },
  { ...tag("1.0.0"), ancestor: false },
  ...["01.0.0", "1.00.0", "1.0.01", "1.0.0-rc.0", "1.0.0+build", "1.0", ""].map(
    tag,
  ),
])
  assert.throws(() => releasePlan({ ...push, ...invalid }));
for (const plan of [rc, stable]) {
  assert.throws(() => checkTags(plan, [plan.tags[0]]), /overwrite/);
}
assert.deepEqual(
  checkTags(stable, ["1.2.2", "1.3.0-rc.1", "latest", "edge"]),
  stable,
);
assert.deepEqual(checkTags(stable, ["2.0.0"]).tags, ["1.2.3", "1.2", "1"]);
assert.deepEqual(checkTags(stable, ["1.10.0"]).tags, ["1.2.3", "1.2"]);
assert.deepEqual(checkTags(stable, ["1.2.4"]).tags, ["1.2.3"]);

const read = (file) => readFileSync(file, "utf8");
const acceptance = load(read(".github/workflows/ci.yml"));
const release = load(read(".github/workflows/release.yml"));
// Exercise the actual integration branches configured for push checks.
const branches = acceptance.on.push.branches.filter((name) => name !== "main");
assert(branches.length > 0);
for (const name of branches)
  assert.throws(() => releasePlan({ ...push, ref: "refs/heads/" + name }));
const readOnly = { contents: "read" };
for (const workflow of [acceptance, release]) {
  assert.deepEqual(workflow.permissions, readOnly);
  for (const job of Object.values(workflow.jobs)) {
    if (workflow === acceptance)
      assert.deepEqual(job.permissions ?? readOnly, readOnly);
    for (const step of job.steps)
      if (step.uses) assert.match(step.uses, /@[a-f0-9]{40}$/);
  }
}
assert.deepEqual(release.on, { push: { branches: ["main"], tags: ["v*"] } });
const { guard, build, publish } = release.jobs;
assert.deepEqual(guard.permissions, { ...readOnly, actions: "read" });
assert(guard.steps.some((s) => s.run === "bash ci/check-main-ci.sh"));
assert.equal(build.needs, "guard");
assert.equal(publish.needs, "build");
for (const job of [build, publish])
  assert.equal(job.environment, "server-release");
assert.deepEqual(build.strategy.matrix.include, [
  { arch: "amd64", runner: "ubuntu-24.04" },
  { arch: "arm64", runner: "ubuntu-24.04-arm" },
]);
const native = acceptance.jobs["native-image"];
assert.deepEqual(native.strategy.matrix, build.strategy.matrix);
for (const job of [build, native])
  assert(job.steps.some((s) => s.run === "bash ci/build-native.sh"));
const buildPath = read("ci/build-native.sh");
for (const build of [
  buildPath,
  ...native.steps
    .map((s) => s.run ?? "")
    .filter((s) => s.includes("docker buildx build")),
])
  assert.match(build, /--no-cache-filter build,runner\s/);
assert.deepEqual(
  read("Dockerfile").match(/^COPY --from=build .*$/gm),
  ["COPY --from=build /app/.next/standalone ./"],
  "Ship one coherent server snapshot",
);
assert.doesNotMatch(buildPath, /--push|type=registry|oras (login|push|tag)\b/);
assert.match(buildPath, /--provenance=mode=max --sbom=true/);
assert.match(buildPath, /--output "type=oci,/);
assert.match(buildPath, /--from-oci-layout --to-oci-layout/);
console.log(
  "Release versions, immutable tags, native builds and permissions passed",
);
