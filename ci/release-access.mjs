// Probe only the read permissions shared with the tag workflow. Never enter
// an environment, install dependencies, create a tag or authorize a release.
import assert from "node:assert/strict";
import { repositoryId } from "./release-acceptance.mjs";
import { request, verifyEnvironment } from "./release-environment.mjs";
import { verifyRules, branch } from "./release-rules.mjs";
import { readPackage } from "./release-source.mjs";

assert.equal(process.env.GITHUB_REPOSITORY, "feedbackland/feedbackland");
assert.equal(process.env.GITHUB_EVENT_NAME, "push");
assert.equal(process.env.GITHUB_REF, "refs/heads/" + branch);
assert.equal(process.env.GITHUB_REF_PROTECTED, "true");
const id = process.env.GITHUB_RUN_ID;
assert.match(id, /^[1-9]\d*$/);
const run = "/actions/runs/" + id;

for (const [label, check] of [
  ["active rulesets", () => verifyRules()],
  ["server environment and allowed refs", () => verifyEnvironment("server")],
  ["widget environment and allowed refs", () => verifyEnvironment("widget")],
  [
    "protected source and review access",
    () => {
      assert.equal(request("/branches/" + branch).protected, true);
      const pr = request("/pulls/10");
      assert.equal(pr.head.repo.id, repositoryId);
      assert.equal(pr.head.ref, branch);
      assert.equal(pr.base.repo.id, repositoryId);
      assert.equal(pr.base.ref, "main");
      assert(Array.isArray(request("/pulls/10/reviews?per_page=1")));
    },
  ],
  [
    "run, job, artifact and approval history access",
    () => {
      assert.equal(request(run).repository.id, repositoryId);
      assert(Array.isArray(request(run + "/jobs?filter=latest").jobs));
      assert(Array.isArray(request(run + "/artifacts").artifacts));
      assert(Array.isArray(request(run + "/approvals")));
    },
  ],
  [
    "package lookup",
    async () => {
      const pkg = await readPackage();
      if (pkg === null) {
        console.log("No readable package. A 404 cannot establish absence.");
        return;
      }
      assert.equal(pkg.package_type, "container");
      assert.equal(pkg.name, "feedbackland");
      assert.equal(pkg.repository.id, repositoryId);
    },
  ],
]) {
  try {
    await check();
    console.log("PASS", label);
  } catch {
    // Don't print raw responses, reviews or private package metadata.
    console.error("FAILED", label);
    process.exitCode = 1;
  }
}
console.log("Read-only access check. All release decisions remain separate.");
