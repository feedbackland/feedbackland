// The only entry point to both publication paths. The checkout and GitHub
// determine the source. There is deliberately no flag for bypassing main.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { mainAcceptance } from "./release-acceptance.mjs";
import { request, verifyEnvironment } from "./release-environment.mjs";
import {
  verifyDecision,
  verifyException,
  verifyVisibility,
} from "./pr10-release.mjs";
import { checkTags, releasePlan } from "./server-release.mjs";
import {
  checkArchive,
  checkWidget,
  checkV5Receipt,
} from "./check-widget-release.mjs";

const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

export async function readPackage() {
  assert(process.env.GH_TOKEN);
  const response = await fetch(
    "https://api.github.com/users/feedbackland/packages/container/feedbackland",
    {
      headers: { Authorization: "Bearer " + process.env.GH_TOKEN },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (response.status === 404) return null;
  assert.equal(response.status, 200, "Cannot verify package visibility");
  return response.json();
}

export function releaseContext(kind, stage, env, runGit = git, read = json) {
  assert(["server", "widget"].includes(kind));
  assert(
    ["guard", "publish", "preflight"].includes(stage) ||
      (kind === "server" && ["upload", "tag"].includes(stage)),
  );
  const {
    GITHUB_EVENT_NAME: event,
    GITHUB_REPOSITORY: repo,
    GITHUB_REF: ref,
    GITHUB_SHA: sha,
  } = env;
  const checkout = runGit("rev-parse", "HEAD");
  const main = runGit("rev-parse", "refs/remotes/origin/main");
  const common = runGit("merge-base", checkout, main);
  const source = common === checkout ? "main" : "pr10";
  if (source === "pr10") {
    assert.equal(common, main, "Bring the integration branch up to date");
    assert(ref.startsWith("refs/tags/"), "Integration pushes cannot publish");
  }
  const context = {
    kind,
    stage,
    event,
    repo,
    ref,
    sha,
    checkout,
    main,
    source,
    tree: runGit("rev-parse", "HEAD^{tree}"),
  };
  const server = read("package.json").version;
  if (kind === "server") {
    context.plan = releasePlan({ ...context, version: server });
  } else {
    checkWidget({
      ...context,
      head: checkout,
      server,
      version: read("feedbackland-react/package.json").version,
    });
  }
  if (stage !== "preflight" && ref.startsWith("refs/tags/"))
    assert.equal(runGit("rev-parse", ref + "^{commit}"), checkout);

  // The committed release record selects a signed, immutable ancestor.
  function requireRecord(version, tag) {
    const record = read("deploy/releases/" + version + ".json");
    assert.match(record.sourceCommit, /^[a-f0-9]{40}$/);
    const target = "refs/tags/" + tag(record.sourceCommit);
    assert.equal(
      runGit("rev-parse", target + "^{commit}"),
      record.sourceCommit,
    );
    runGit("merge-base", "--is-ancestor", record.sourceCommit, checkout);
  }
  if (kind === "widget") {
    requireRecord(server, () => "server-v" + server);
    context.previous = "stable";
  } else if (source === "pr10" && context.plan.kind !== "edge") {
    if (server === "1.0.0-rc.1") {
      requireRecord("pr10-edge", (commit) => "server-pr10-edge-" + commit);
      context.previous = "edge";
    } else {
      requireRecord("1.0.0-rc.1", () => "server-v1.0.0-rc.1");
      context.previous = "baseline";
    }
  }
  return context;
}

export async function authorize(
  context,
  {
    get = request,
    env = process.env,
    read = json,
    visibility = readPackage,
  } = {},
) {
  const { kind, stage, source, plan, sha } = context;
  assert.notEqual(stage, "preflight");
  const environment = verifyEnvironment(kind, get);
  if (source === "main") {
    const checks = await mainAcceptance(get, sha, stage === "guard", kind);
    if (context.ref === "refs/heads/main")
      assert.equal(
        get("/branches/main").commit.sha,
        sha,
        "Superseded main push",
      );
    if (kind === "widget" && stage === "publish")
      checkV5Receipt(env.WIDGET_INTEGRITY, checks.widgetDigest);
    return checks ?? plan;
  }
  const proof = verifyException(
    get,
    context,
    read(env.GITHUB_EVENT_PATH),
    env,
    environment,
  );
  if (kind === "server") await verifyVisibility(context, visibility);
  if (kind === "widget" && stage === "publish")
    checkV5Receipt(env.WIDGET_INTEGRITY, proof.widgetDigest);
  return { ...plan, approval: proof };
}

function preflight(tag) {
  assert(!process.env.GITHUB_ACTIONS, "Preflight is a local read-only check");
  assert(tag && process.argv.length === 4);
  const kind = tag.startsWith("feedbackland-react@") ? "widget" : "server";
  const context = releaseContext(kind, "preflight", {
    GITHUB_EVENT_NAME: "push",
    GITHUB_REPOSITORY: "feedbackland/feedbackland",
    GITHUB_REF: "refs/tags/" + tag,
    GITHUB_SHA: git("rev-parse", "HEAD"),
  });
  assert.equal(context.source, "pr10");
  assert.equal(git("status", "--porcelain"), "", "Use a clean checkout");
  assert.equal(
    git("ls-remote", "--tags", "origin", context.ref),
    "",
    "Tag already exists",
  );
  verifyEnvironment(kind);
  const decision = verifyDecision(request, context);
  console.log("Verified PR #10 checks and review", JSON.stringify(decision));
  console.log("Registry, signature and deployment checks are still required.");
}

if (import.meta.main && process.argv[2] === "preflight") {
  preflight(process.argv[3]);
} else if (import.meta.main) {
  const [kind, stage, ...extra] = process.argv.slice(2);
  assert(!extra.length);
  const context = releaseContext(kind, stage, process.env);
  if (stage === "publish" && kind === "widget") {
    checkArchive(
      readFileSync(process.env.RUNNER_TEMP + "/packed/verified-widget.tgz"),
      process.env.WIDGET_INTEGRITY,
    );
    verifyPrevious(context.previous);
  }
  let plan = await authorize(context);
  if (kind === "widget" && stage === "guard") {
    const digest = plan.approval?.widgetDigest ?? plan.widgetDigest;
    assert.match(digest, /^sha256:[0-9a-f]{64}$/);
    appendFileSync(process.env.GITHUB_OUTPUT, "widgetDigest=" + digest + "\n");
  }
  if (plan?.approval)
    console.error("Verified release approval", JSON.stringify(plan.approval));
  if (context.previous && stage === "guard") verifyPrevious(context.previous);
  if (stage === "tag") {
    const existing = readFileSync(
      process.env.RUNNER_TEMP + "/previous-tags",
      "utf8",
    )
      .trim()
      .split(/\s+/);
    if (plan.approval?.action === "private") {
      assert(
        !existing.includes("edge"),
        "The first private edge already exists",
      );
    }
    plan = checkTags(plan, existing);
  }
  if (kind === "server") console.log(JSON.stringify(plan));
}

function verifyPrevious(previous) {
  execFileSync("bash", ["ci/verify-published.sh", previous], {
    stdio: ["ignore", "ignore", "inherit"],
  });
}
