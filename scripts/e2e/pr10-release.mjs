// Real, isolated git ancestry and local API fixtures. No network or credentials.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authorize, releaseContext } from "../../ci/release-source.mjs";
import { verifyDecision } from "../../ci/pr10-release.mjs";
import { branch, policies, verifyRules } from "../../ci/release-rules.mjs";

const cwd = mkdtempSync(join(tmpdir(), "pr10-release-"));
const git = (...args) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
    env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1" },
  }).trim();
const commit = (name) => {
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--allow-empty",
    "--quiet",
    "-m",
    name,
  );
  return git("rev-parse", "HEAD");
};
const repo = "feedbackland/feedbackland";
const id = 887921535;
const owners = [188347438, 28001064];
const merge = "b".repeat(40);
const first = "1.0.0-rc.1";
const widget = "feedbackland-react@3.0.0";
const integrity = "sha512-" + Buffer.alloc(64).toString("base64");
const widgetDigest =
  "sha256:" +
  createHash("sha256")
    .update(integrity + "\n")
    .digest("hex");
const mainRef = "refs/remotes/origin/main";
const success = { status: "completed", conclusion: "success" };
const finished = "2026-12-22T01:00:00Z";
const reviewed = "2026-12-22T01:05:00Z";
const created = "2026-12-22T01:10:00Z";
let main, sha, previous;

function fixture(tag = "server-v" + first, stage = "publish") {
  const edge = tag.startsWith("server-pr10-edge-");
  const kind = tag === widget ? "widget" : "server";
  const version = edge
    ? first
    : kind === "widget"
      ? "1.0.0"
      : tag.slice("server-v".length);
  const ref = "refs/tags/" + tag;
  const path =
    ".github/workflows/release" + (kind === "server" ? "" : "-widget") + ".yml";
  const env = {
    GITHUB_EVENT_NAME: "push",
    GITHUB_REPOSITORY: repo,
    GITHUB_REF: ref,
    GITHUB_SHA: sha,
    GITHUB_RUN_ID: "77",
    GITHUB_ACTOR_ID: String(owners[1]),
    GITHUB_EVENT_PATH: "event",
    GITHUB_WORKFLOW_REF: repo + "/" + path + "@" + ref,
    GITHUB_WORKFLOW_SHA: sha,
    GITHUB_REF_PROTECTED: "true",
    WIDGET_INTEGRITY: integrity,
  };
  const push = {
    ref,
    repository: { id },
    created: true,
    forced: false,
    deleted: false,
    before: "0".repeat(40),
    after: sha,
    sender: { id: owners[1] },
  };
  const environment = {
    id: 25,
    name: kind + "-release",
    can_admins_bypass: false,
    protection_rules: [
      {
        type: "required_reviewers",
        reviewers: owners.map((id) => ({ type: "User", reviewer: { id } })),
        prevent_self_review: true,
      },
    ],
    deployment_branch_policy: {
      protected_branches: false,
      custom_branch_policies: true,
    },
  };
  const allowed =
    kind === "widget"
      ? [{ type: "tag", name: "feedbackland-react@*" }]
      : [
          { type: "branch", name: "main" },
          { type: "tag", name: "server-v*" },
          { type: "tag", name: "server-pr10-edge-*" },
        ];
  const pull = {
    id: 4908407593,
    number: 10,
    head: { repo: { id }, ref: branch, sha },
    base: { repo: { id }, ref: "main", sha: main },
    merge_commit_sha: merge,
    state: "open",
    draft: false,
    mergeable: true,
    merged: false,
    auto_merge: null,
  };
  const review = {
    id: 42,
    state: "APPROVED",
    user: { id: owners[0] },
    commit_id: sha,
    submitted_at: reviewed,
    body: "PR #10 " + (edge ? "private" : "public") + " " + tag + " " + sha,
  };
  const approval = {
    environments: [{ id: 25, name: environment.name }],
    user: { id: owners[0] },
    state: "approved",
  };
  const pkg = {
    name: "feedbackland",
    package_type: "container",
    owner: { id: owners[0] },
    repository: { id },
    visibility: edge ? "private" : "public",
  };
  const api = {
    ["/environments/" + environment.name]: environment,
    ["/environments/" + environment.name + "/deployment-branch-policies"]: {
      branch_policies: allowed,
      total_count: allowed.length,
    },
    "/rulesets?per_page=100": policies.map(({ name }, id) => ({ name, id })),
    ["/branches/" + branch]: { protected: true, commit: { sha } },
    "/branches/main": { commit: { sha: main } },
    "/pulls/10": pull,
    "/pulls/10/reviews?per_page=100&page=1": [review],
    ["/git/ref/tags/" + tag]: { ref, object: { type: "commit", sha } },
    ["/git/commits/" + merge]: {
      sha: merge,
      tree: { sha: git("rev-parse", "HEAD^{tree}") },
      parents: [{ sha: main }, { sha }],
    },
    "/actions/runs/77": {
      repository: { id },
      head_sha: sha,
      path,
      actor: { id: owners[1] },
      triggering_actor: { id: owners[1] },
      event: "push",
      created_at: created,
    },
    "/actions/runs/77/approvals": [approval],
  };
  for (const [i, rule] of policies.entries())
    api["/rulesets/" + i] = {
      ...structuredClone(rule),
      source_type: "Repository",
      source: repo,
    };
  function acceptance(event, number, ref, tested) {
    const run = {
      ...success,
      event,
      id: number,
      workflow_id: 15,
      run_attempt: 1,
      repository: { id },
      head_repository: { id },
      head_sha: sha,
      head_branch: ref,
      display_title: "Acceptance " + event + " " + tested,
      path: ".github/workflows/ci.yml",
      pull_requests: event === "pull_request" ? [structuredClone(pull)] : [],
    };
    const jobs = [
      "foundations",
      "widget",
      "development-boot",
      "native-identity",
      "native-image (amd64, ubuntu-24.04)",
      "native-image (arm64, ubuntu-24.04-arm)",
    ].map((name) => ({
      ...success,
      run_id: number,
      run_attempt: 1,
      name,
      head_sha: sha,
      completed_at: finished,
    }));
    const result = { total_count: 1, workflow_runs: [run] };
    api[
      "/actions/runs?event=" +
        event +
        "&branch=" +
        ref +
        "&head_sha=" +
        sha +
        "&per_page=100"
    ] = result;
    api["/actions/runs/" + number + "/jobs?filter=latest&per_page=100"] = {
      total_count: jobs.length,
      jobs,
    };
    const receipt = {
      name: "widget-v5-1.txt",
      digest: widgetDigest,
      expired: false,
      size_in_bytes: 96,
      workflow_run: {
        id: number,
        repository_id: id,
        head_repository_id: id,
        head_sha: sha,
        head_branch: ref,
      },
    };
    const records = { artifacts: [receipt], total_count: 1 };
    api["/actions/runs/" + number + "/artifacts?per_page=100"] = records;
    return { jobs, run, result, receipt, records };
  }
  const builds = [
    acceptance("push", 1, branch, sha),
    acceptance("pull_request", 2, branch, merge),
  ];
  const mainBuild = acceptance("push", 3, "main", sha);
  const files = {
    "package.json": { version },
    "feedbackland-react/package.json": { version: "3.0.0" },
    event: push,
    "deploy/releases/pr10-edge.json": { sourceCommit: previous },
    ["deploy/releases/" + first + ".json"]: { sourceCommit: previous },
    "deploy/releases/1.0.0.json": { sourceCommit: previous },
  };
  const get = (path) => {
    assert(Object.hasOwn(api, path), "Unexpected request " + path);
    return api[path];
  };
  const read = (file) => {
    assert(Object.hasOwn(files, file), "Unexpected file " + file);
    return files[file];
  };
  return {
    api,
    env,
    files,
    get,
    read,
    pkg,
    review,
    approval,
    pull,
    builds,
    mainBuild,
    push,
    environment,
    ref,
    kind,
    stage,
  };
}

async function check(f) {
  const { kind, stage, env, read, get } = f;
  const ctx = releaseContext(kind, stage, env, git, read);
  return authorize(ctx, { env, read, get, visibility: async () => f.pkg });
}

try {
  git("init", "--quiet", "-b", "main");
  main = commit("base");
  git("update-ref", mainRef, main);
  git("checkout", "-q", "-b", branch);
  previous = commit("private build");
  git("tag", "server-pr10-edge-" + previous, previous);
  sha = commit("reviewed release");
  const edge = "server-pr10-edge-" + sha;
  const rc = "server-v" + first;
  const f = fixture(edge);
  const preflight = releaseContext("server", "preflight", f.env, git, f.read);
  assert.equal(verifyDecision(f.get, preflight).sha, sha);
  await assert.rejects(
    authorize(preflight, { get: f.get, env: f.env, read: f.read }),
    /preflight/,
  );
  assert.throws(
    () => releaseContext("server", "guard", f.env, git, f.read),
    /git rev-parse/,
  );
  git("tag", edge, sha);
  git("tag", rc, sha);
  const prepare = fixture(edge, "guard");
  prepare.pkg = null;
  assert.deepEqual((await check(prepare)).tags, ["edge"]);
  assert.deepEqual((await check(fixture(edge, "upload"))).tags, ["edge"]);
  assert.deepEqual((await check(fixture(edge, "tag"))).tags, ["edge"]);
  assert.deepEqual((await check(fixture(rc))).tags, [first]);
  assert.equal((await check(fixture(rc, "guard"))).approval.merge, merge);
  const paginated = fixture();
  paginated.api["/pulls/10/reviews?per_page=100&page=1"] = Array(100).fill({
    state: "COMMENTED",
  });
  paginated.api["/pulls/10/reviews?per_page=100&page=2"] = [paginated.review];
  assert.equal((await check(paginated)).approval.review, 42);

  let rejected = 0;
  async function reject(change, tag = rc, stage = "publish") {
    const f = fixture(tag, stage);
    change(f);
    await assert.rejects(check(f), change.toString());
    rejected++;
  }
  for (const change of [
    (f) => (f.env.GITHUB_REF = "refs/heads/" + branch),
    (f) => (f.env.GITHUB_EVENT_NAME = "pull_request"),
    (f) => (f.env.GITHUB_REPOSITORY = "another/repo"),
    (f) => (f.env.GITHUB_SHA = previous),
    (f) => (f.env.GITHUB_WORKFLOW_SHA = previous),
    (f) => (f.env.GITHUB_WORKFLOW_REF = "other"),
    (f) => (f.env.GITHUB_REF_PROTECTED = "false"),
    (f) => (f.push.forced = true),
    (f) => (f.push.deleted = true),
    (f) => (f.push.created = false),
    (f) => (f.push.after = main),
    (f) => (f.push.before = main),
    (f) => (f.push.sender.id = 123),
    (f) => (f.api["/git/ref/tags/" + rc].object.sha = previous),
    (f) => (f.api["/git/ref/tags/" + rc].object.type = "tag"),
    (f) => (f.api["/actions/runs/77"].triggering_actor.id = 123),
    (f) => (f.api["/rulesets/0"].enforcement = "evaluate"),
    (f) => f.api["/rulesets/1"].bypass_actors.push({ actor_id: 23 }),
    (f) => f.api["/rulesets/2"].rules.pop(),
    (f) => (f.api["/branches/" + branch].protected = false),
    (f) => (f.api["/branches/" + branch].commit.sha = main),
    (f) => (f.api["/branches/main"].commit.sha = previous),
    (f) => (f.pull.state = "closed"),
    (f) => (f.pull.merged = true),
    (f) => (f.pull.draft = true),
    (f) => (f.pull.mergeable = null),
    (f) => (f.pull.auto_merge = {}),
    (f) => (f.pull.head.repo.id = 999),
    (f) => (f.pull.head.ref = "another"),
    (f) => (f.pull.head.sha = previous),
    (f) => (f.pull.base.sha = previous),
    (f) => (f.api["/git/commits/" + merge].tree.sha = main),
    (f) => f.api["/git/commits/" + merge].parents.reverse(),
    (f) => (f.builds[1].run.pull_requests[0].number = 11),
    (f) => (f.builds[1].run.pull_requests[0].base.sha = previous),
    (f) => (f.builds[1].run.display_title = "Acceptance pull_request " + sha),
    (f) => (f.review.state = "COMMENTED"),
    (f) => (f.review.state = "DISMISSED"),
    (f) => (f.review.user.id = owners[1]),
    (f) => (f.review.commit_id = main),
    (f) => (f.review.body += " extra"),
    (f) => (f.review.body = "PR #10 public " + widget + " " + sha),
    (f) => (f.review.submitted_at = "2026-12-22T00:59:59Z"),
    (f) => (f.review.submitted_at = "2026-12-22T01:10:01Z"),
    (f) =>
      f.api["/pulls/10/reviews?per_page=100&page=1"].push({
        ...f.review,
        state: "CHANGES_REQUESTED",
      }),
    (f) => (f.environment.protection_rules = []),
    (f) => (f.environment.can_admins_bypass = true),
    (f) => (f.approval.state = "rejected"),
    (f) =>
      f.api["/actions/runs/77/approvals"].push({
        ...f.approval,
        state: "rejected",
      }),
    (f) => f.api["/actions/runs/77/approvals"].pop(),
    (f) => (f.approval.user.id = owners[1]),
    (f) => (f.approval.user.id = 777),
    (f) => (f.approval.environments[0].id = 54),
    (f) => (f.pkg = null),
    (f) => (f.pkg.repository.id = 123),
    (f) => (f.pkg.visibility = "private"),
    (f) => (f.files["deploy/releases/pr10-edge.json"].sourceCommit = main),
    (f) => delete f.files["deploy/releases/pr10-edge.json"],
    (f) => (f.files["package.json"].version = "1.0.0"),
  ])
    await reject(change);

  for (const i of [0, 1]) {
    for (const change of [
      (b) => (b.run.status = "in_progress"),
      (b) => (b.run.conclusion = "failure"),
      (b) => (b.run.head_sha = main),
      (b) => (b.run.head_repository.id = 99),
      (b) => (b.run.path = ".github/workflows/other.yml"),
      (b) => (b.run.run_attempt = 2),
      (b) => b.jobs.pop(),
      (b) => (b.jobs[0].name = "different"),
      (b) => (b.jobs[0].conclusion = "skipped"),
      (b) => (b.jobs[0].completed_at = "invalid"),
      (b) => {
        b.result.total_count++;
        b.result.workflow_runs.push({ ...b.run, id: 44, status: "queued" });
      },
    ])
      await reject((f) => change(f.builds[i]));
  }
  await reject((f) => (f.pkg.visibility = "public"), edge);
  await reject((f) => (f.pkg = null), edge);
  await reject(
    (f) => (f.review.body = "PR #10 public " + edge + " " + sha),
    edge,
    "upload",
  );
  await reject(() => {}, edge, "guard");
  await reject((f) => (f.pkg.visibility = "public"), edge, "upload");
  await reject((f) => (f.pull.state = "closed"), rc, "tag");
  await reject((f) => (f.review.state = "DISMISSED"), rc, "upload");
  await reject(() => {}, "server-v1.1.0");
  const config = fixture();
  verifyRules(config.get, { admin: true });
  delete config.api["/rulesets/1"].bypass_actors;
  verifyRules(config.get);
  assert.throws(
    () => verifyRules(config.get, { admin: true }),
    /ruleset write access/,
  );
  const stable = "server-v1.0.0";
  previous = sha;
  sha = commit("stable with baseline");
  git("tag", stable, sha);
  await reject(
    (f) => (f.files["deploy/releases/" + first + ".json"].sourceCommit = main),
    stable,
  );
  assert.deepEqual((await check(fixture(stable))).tags, [
    "1.0.0",
    "1.0",
    "1",
    "latest",
  ]);
  previous = sha;
  sha = commit("widget with stable record");
  git("tag", widget, sha);
  assert.equal((await check(fixture(widget))).approval.tag, widget);
  assert.equal(
    (await check(fixture(widget, "guard"))).approval.widgetDigest,
    widgetDigest,
  );
  for (const change of [
    (f) => (f.builds[0].receipt.name = "widget-v5-2.txt"),
    (f) => (f.builds[0].receipt.expired = true),
    (f) => (f.builds[1].receipt.digest = "sha256:" + "f".repeat(64)),
    (f) => (f.builds[1].receipt.size_in_bytes = 97),
    (f) => (f.builds[1].receipt.workflow_run.id = 1),
    (f) => (f.builds[1].receipt.workflow_run.head_repository_id = 1),
    (f) => (f.builds[0].receipt.workflow_run.head_sha = merge),
    (f) => (f.builds[0].records.total_count = 2),
    (f) => {
      const { records, receipt } = f.builds[1];
      records.artifacts.push(receipt);
      records.total_count++;
    },
    (f) => (f.builds[0].records.artifacts = []),
  ])
    await reject(change, widget, "guard");
  await reject(
    (f) =>
      (f.env.WIDGET_INTEGRITY =
        "sha512-" + Buffer.alloc(64, 1).toString("base64")),
    widget,
  );
  await reject((f) => delete f.env.WIDGET_INTEGRITY, widget);
  await reject((f) => (f.review.state = "DISMISSED"), widget);
  await reject(
    (f) => (f.files["deploy/releases/1.0.0.json"].sourceCommit = main),
    widget,
  );
  await reject(
    (f) => (f.review.body = "PR #10 public " + stable + " " + sha),
    widget,
  );
  await reject(
    (f) => (f.files["feedbackland-react/package.json"].version = "3.0.1"),
    widget,
  );
  git("update-ref", mainRef, sha);
  const normal = fixture(widget);
  normal.api["/pulls/10"] = null;
  assert.deepEqual(await check(normal), { widgetDigest });
  const wrongWidget = fixture(widget);
  wrongWidget.mainBuild.receipt.digest = "sha256:" + "c".repeat(64);
  await assert.rejects(check(wrongWidget), /accepted by V5/);
  normal.mainBuild.run.conclusion = "failure";
  await assert.rejects(check(normal), /did not pass/);
  const mainEdge = fixture(edge);
  mainEdge.env.GITHUB_REF = "refs/heads/main";
  mainEdge.api["/branches/main"].commit.sha = sha;
  assert.deepEqual(await check(mainEdge), { kind: "edge", tags: ["edge"] });
  await reject(() => {}, edge);
  console.log(
    "PR #10 release pathways passed with " + rejected + " rejected inputs.",
  );
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
