import assert from "node:assert/strict";
import { owners } from "./release-environment.mjs";
import { verifyRules } from "./release-rules.mjs";
import { prAcceptance, repositoryId } from "./release-acceptance.mjs";

function ownerApproval(get, action, tag, sha) {
  // GitHub returns reviews chronologically. A dismissal, change request
  // or replacement approval invalidates the previous decision.
  let decision;
  for (let page = 1; ; page++) {
    const reviews = get("/pulls/10/reviews?per_page=100&page=" + page);
    for (const review of reviews) {
      if (
        review.user?.id === owners[0] &&
        !["COMMENTED", "PENDING"].includes(review.state)
      )
        decision = review;
    }
    if (reviews.length < 100) break;
  }
  assert.equal(
    decision?.state,
    "APPROVED",
    "Missing release-owner approval on PR #10",
  );
  assert.equal(decision.commit_id, sha);
  const expected = ["PR #10", action, tag, sha].join(" ");
  assert(
    decision.body.trim() === expected,
    "Approval must name this action, tag and commit",
  );
  return decision;
}

function checkTag(get, context, push, env) {
  const { kind, sha, ref, repo } = context;
  const workflow =
    ".github/workflows/release" + (kind === "server" ? "" : "-widget") + ".yml";
  assert.equal(env.GITHUB_REF_PROTECTED, "true");
  assert.equal(env.GITHUB_WORKFLOW_REF, repo + "/" + workflow + "@" + ref);
  assert.equal(env.GITHUB_WORKFLOW_SHA, sha);
  assert.match(env.GITHUB_RUN_ID, /^[1-9]\d*$/);
  assert.equal(push.ref, ref);
  assert.equal(push.repository.id, repositoryId);
  assert.equal(push.created, true);
  assert.equal(push.deleted, false);
  assert.equal(push.forced, false);
  assert.equal(push.before, "0".repeat(40));
  assert.equal(push.after, sha);
  assert(
    owners.includes(push.sender.id),
    "A release owner must create the tag",
  );
  assert.equal(env.GITHUB_ACTOR_ID, String(push.sender.id));
  const live = get("/git/ref/" + ref.slice("refs/".length));
  assert.equal(live.ref, ref);
  assert.equal(live.object.type, "commit", "Use a lightweight release tag");
  assert.equal(live.object.sha, sha);

  const run = get("/actions/runs/" + env.GITHUB_RUN_ID);
  assert.equal(run.event, "push");
  assert.equal(run.path, workflow);
  assert.equal(run.head_sha, sha);
  assert.equal(run.repository.id, repositoryId);
  assert.equal(run.actor.id, push.sender.id);
  assert(owners.includes(run.triggering_actor.id));
  return run;
}

// Also usable by the release owner before creating the immutable Git tag.
export function verifyDecision(get, context) {
  const { kind, plan, ref, sha } = context;
  assert.equal(context.repo, "feedbackland/feedbackland");
  assert.equal(context.event, "push");
  assert.equal(context.source, "pr10");
  assert(ref.startsWith("refs/tags/"));
  verifyRules(get);
  const checks = prAcceptance(get, context);
  const tag = ref.slice("refs/tags/".length);
  const action =
    kind === "server" && plan.kind === "edge" ? "private" : "public";
  const review = ownerApproval(get, action, tag, sha);
  assert(
    checks.completed <= Date.parse(review.submitted_at),
    "Review the commit after both acceptance runs pass",
  );
  return {
    tag,
    sha,
    action,
    review: review.id,
    approvedAt: review.submitted_at,
    ...checks,
  };
}

export function verifyException(get, context, push, env, environment) {
  const run = checkTag(get, context, push, env);
  const proof = verifyDecision(get, context);
  assert(
    Date.parse(proof.approvedAt) <= Date.parse(run.created_at),
    "Approve the release before creating the tag",
  );

  if (context.stage !== "guard") {
    assert(Number.isSafeInteger(environment.id));
    const history = get("/actions/runs/" + env.GITHUB_RUN_ID + "/approvals");
    const approvals = history.filter((entry) =>
      entry.environments.some(
        (e) => e.id === environment.id && e.name === environment.name,
      ),
    );
    assert(approvals.length, "Missing protected environment approval");
    for (const approval of approvals) {
      assert.equal(approval.state, "approved");
      assert(owners.includes(approval.user.id));
      assert.notEqual(approval.user.id, run.actor.id);
      assert.notEqual(approval.user.id, run.triggering_actor.id);
    }
  }
  return proof;
}

export async function verifyVisibility({ plan, stage }, readPackage) {
  const pkg = await readPackage();
  // Two native jobs can race the first digest upload. Only initialization
  // may see 404, and the index cannot be created until private is confirmed.
  if (plan.kind === "edge" && stage === "guard") {
    assert.equal(pkg, null, "Bootstrap requires a new package");
    return;
  }
  if (plan.kind === "edge" && !pkg && stage === "upload") return;
  assert(pkg, "Missing release package");
  assert.equal(pkg.name, "feedbackland");
  assert.equal(pkg.package_type, "container");
  assert.equal(pkg.owner.id, owners[0]);
  assert.equal(pkg.repository.id, repositoryId);
  assert.equal(
    pkg.visibility,
    plan.kind === "edge" ? "private" : "public",
    "The owner must verify registry visibility separately",
  );
}
