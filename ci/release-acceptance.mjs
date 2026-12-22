import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { branch } from "./release-rules.mjs";

export const repositoryId = 887921535;
const required = [
  "foundations",
  "widget",
  "development-boot",
  "native-image (amd64, ubuntu-24.04)",
  "native-image (arm64, ubuntu-24.04-arm)",
  "native-identity",
];
const workflow = ".github/workflows/ci.yml";

function latestRun(get, event, ref, sha) {
  // A workflow existing only on the PR branch need not be resolvable by
  // filename on the default branch. Filter by path, never by display name.
  const query = new URLSearchParams({
    event,
    branch: ref,
    head_sha: sha,
    per_page: 100,
  });
  const result = get("/actions/runs?" + query);
  assert.equal(
    result.workflow_runs.length,
    result.total_count,
    "Incomplete CI result set",
  );
  const runs = result.workflow_runs.filter((run) => run.path === workflow);
  for (const run of runs) {
    assert.equal(run.event, event);
    assert.equal(run.repository.id, repositoryId);
    assert.equal(run.head_repository.id, repositoryId);
    assert.equal(run.head_branch, ref);
    assert.equal(run.head_sha, sha);
    assert(
      Number.isSafeInteger(run.id) && Number.isSafeInteger(run.run_attempt),
    );
  }
  return runs.sort((a, b) => b.id - a.id)[0];
}

function passed(run) {
  assert.equal(run?.status, "completed", "Exact acceptance run incomplete");
  assert.equal(run.conclusion, "success", "Acceptance did not pass");
}

// Only a push to main can race its own acceptance run.
export async function mainAcceptance(get, sha, wait) {
  for (let attempt = 0; attempt < (wait ? 150 : 1); attempt++) {
    const run = latestRun(get, "push", "main", sha);
    if (!wait || run?.status === "completed") {
      passed(run);
      return run.id;
    }
    await sleep(30_000);
  }
  assert.fail("Timed out waiting for main acceptance");
}

function completedAt(get, run, tested) {
  passed(run);
  assert.equal(run.display_title, "Acceptance " + run.event + " " + tested);
  const { jobs, total_count } = get(
    "/actions/runs/" + run.id + "/jobs?filter=latest&per_page=100",
  );
  assert.equal(jobs.length, total_count);
  assert.deepEqual(jobs.map((job) => job.name).sort(), [...required].sort());
  for (const job of jobs) {
    assert.equal(job.run_id, run.id);
    assert.equal(job.run_attempt, run.run_attempt);
    assert.equal(job.head_sha, run.head_sha);
    passed(job);
  }
  return Math.max(...jobs.map((job) => Date.parse(job.completed_at)));
}

function checkPull(pull, sha, main) {
  assert.equal(pull.number, 10);
  assert.equal(pull.id, 4908407593);
  assert.equal(pull.head.repo.id, repositoryId);
  assert.equal(pull.base.repo.id, repositoryId);
  assert.equal(pull.head.ref, branch);
  assert.equal(pull.base.ref, "main");
  assert.equal(pull.head.sha, sha);
  assert.equal(pull.base.sha, main);
}

export function prAcceptance(get, { sha, main, tree }) {
  const head = get("/branches/" + branch);
  assert.equal(head.protected, true, "Protect the integration branch first");
  assert.equal(head.commit.sha, sha);
  assert.equal(get("/branches/main").commit.sha, main);
  const pull = get("/pulls/10");
  checkPull(pull, sha, main);
  assert.equal(pull.state, "open");
  assert.equal(pull.draft, false);
  assert.equal(pull.merged, false);
  assert.equal(pull.mergeable, true);
  assert.equal(pull.auto_merge, null);
  const merge = pull.merge_commit_sha;
  assert.match(merge, /^[a-f0-9]{40}$/);
  const commit = get("/git/commits/" + merge);
  assert.equal(commit.sha, merge);
  assert.deepEqual(
    commit.parents.map((parent) => parent.sha),
    [main, sha],
  );
  assert.equal(
    commit.tree.sha,
    tree,
    "The tested merge must match the release tree",
  );

  const push = latestRun(get, "push", branch, sha);
  const pr = latestRun(get, "pull_request", branch, sha);
  const completed = Math.max(
    completedAt(get, push, sha),
    completedAt(get, pr, merge),
  );
  assert(Number.isFinite(completed));
  assert(Number.isSafeInteger(push.workflow_id));
  assert.equal(push.workflow_id, pr.workflow_id);
  assert.equal(pr.pull_requests.length, 1);
  checkPull(pr.pull_requests[0], sha, main);
  return { merge, push: push.id, pullRequest: pr.id, completed };
}
