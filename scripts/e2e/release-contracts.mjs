// Public fixture only. Never invoke a registry, credentials or signing service.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { checkEnvironment } from "../../ci/release-environment.mjs";
import { branch } from "../../ci/release-rules.mjs";
import { checkArchive, checkWidget } from "../../ci/check-widget-release.mjs";
import { checkPublisher } from "../../ci/widget-publisher.mjs";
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
  source: "main",
};
const tag = (version) => ({
  ...push,
  main: "b".repeat(40),
  ref: "refs/tags/server-v" + version,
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
  { ...tag("1.0.0"), ref: "refs/tags/v1.0.0" },
  { ...tag("1.0.0-rc.1"), ref: "refs/tags/v1.0.0-rc.1" },
  { ...tag("1.0.0"), source: undefined },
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
const access = load(read(".github/workflows/release-access.yml"));
const release = load(read(".github/workflows/release.yml"));
// Exercise the actual integration branches configured for push checks.
const branches = acceptance.on.push.branches.filter((name) => name !== "main");
assert.deepEqual(branches, [branch]);
for (const name of branches)
  assert.throws(() => releasePlan({ ...push, ref: "refs/heads/" + name }));
const widget = load(read(".github/workflows/release-widget.yml"));
const trust = {
  id: "fixture",
  type: "github",
  file: "release-widget.yml",
  repository: push.repo,
  environment: widget.jobs.publish.environment,
  permissions: ["createStagedPackage", "createPackage"],
};
const listed = JSON.stringify(trust);
checkPublisher(listed);
checkPublisher(JSON.stringify([trust]));
for (const input of [
  "",
  "[]",
  "null",
  listed + "\n" + listed,
  JSON.stringify([trust, trust]),
])
  assert.throws(() => checkPublisher(input));
for (const invalid of [
  { type: "gitlab" },
  { id: undefined },
  { file: "release.yml" },
  { repository: "feedbackland/feedbackland-react" },
  { environment: "" },
  { environment: "server-release" },
  { permissions: undefined },
  { permissions: ["createStagedPackage"] },
  { permissions: [...trust.permissions, "updateDistTags"] },
  { permissions: [...trust.permissions, "createPackage"] },
  { extra: true },
])
  assert.throws(() => checkPublisher(JSON.stringify({ ...trust, ...invalid })));
const known =
  "sha512-3a81oZNherrMQXNJriBBMRLm+k6JqX6iCp7u5ktV05ohkpkqJ0/BqDa6PCOj/uu9RU1EI2Q86A4qmslPpUyknw==";
checkArchive(Buffer.from("abc"), known);
assert.throws(() => checkArchive(Buffer.from("abc"), undefined));
assert.throws(() => checkArchive(Buffer.from("abd"), known));
const widgetTag = {
  repo: push.repo,
  event: "push",
  ref: "refs/tags/feedbackland-react@3.0.0",
  version: "3.0.0",
  sha,
  head: sha,
  source: "main",
  server: "1.0.0",
};
checkWidget(widgetTag);
for (const invalid of [
  { event: "pull_request" },
  { repo: "another/repository" },
  { head: "b".repeat(40) },
  { source: undefined },
  { server: "1.0.0-rc.1" },
  { version: "3.0.1" },
  { ref: "refs/tags/v3.0.0" },
  { ref: "refs/heads/main" },
])
  assert.throws(() => checkWidget({ ...widgetTag, ...invalid }));
const guardPermissions = {
  contents: "read",
  actions: "read",
  "pull-requests": "read",
};
assert.equal(
  acceptance["run-name"],
  "Acceptance ${{ github.event_name }} ${{ github.sha }}",
);
assert.deepEqual(widget.on, { push: { tags: ["feedbackland-react@*"] } });
assert(
  widget.jobs.verify.steps.some(
    (s) => s.run === "node ci/release-source.mjs widget guard",
  ),
);
assert.equal(widget.jobs.publish.needs, "verify");
const { readback } = widget.jobs;
assert.deepEqual(widget.jobs.publish.outputs, {
  attempt: "${{ github.run_attempt }}",
});
assert.deepEqual(readback.needs, ["verify", "publish"]);
assert.deepEqual(readback.permissions, { contents: "read" });
assert(!readback.environment);
assert.deepEqual(
  readback.steps.filter((step) => step.run),
  [
    {
      run: "node ci/verify-widget-registry.mjs",
      env: {
        WIDGET_INTEGRITY: "${{ needs.verify.outputs.integrity }}",
        PUBLISH_ATTEMPT: "${{ needs.publish.outputs.attempt }}",
      },
    },
  ],
);
assert.equal(readback.steps[0].with["persist-credentials"], false);
const publicCheck = acceptance.jobs.widget.steps.find(
  (step) => step.run === "node scripts/e2e/public-release-checks.mjs",
);
assert.match(publicCheck.if, /github\.ref_protected/);
assert.match(publicCheck.if, /github\.event_name == 'push'/);
assert.match(publicCheck.if, /\[public-checks\]/);
assert(!publicCheck.env);
const retirement = acceptance.jobs.widget.steps.find((step) =>
  step.run?.includes("ci/retirement-check.mjs --all-2x"),
);
assert.equal(
  retirement.run,
  "bash ci/widget-browsers.sh ci/retirement-check.mjs --all-2x",
);
const consumers = acceptance.jobs.widget.steps;
const consumerIndex = consumers.findIndex((step) => step.id === "consumer");
assert(consumerIndex > 0);
assert.deepEqual(consumers[consumerIndex - 1], {
  run: "docker build --target browsers -f ci/phase-six-runner.Dockerfile --tag feedbackland:widget-browsers .",
});
const browserRunner = read("ci/phase-six-runner.Dockerfile");
const browserPin = browserRunner.match(
  /^FROM mcr\.microsoft\.com\/playwright:v([\d.]+)-noble@sha256:[a-f0-9]{64} AS browsers$/m,
);
assert.equal(
  browserPin?.[1],
  JSON.parse(read("package-lock.json")).packages["node_modules/playwright"]
    .version,
);
assert.match(browserRunner, /^FROM browsers AS docker_browsers$/m);
assert.match(browserRunner, /^FROM docker_browsers AS verification$/m);
assert.doesNotMatch(JSON.stringify(acceptance.jobs), /playwright install/);
assert.deepEqual(consumers[consumerIndex], {
  id: "consumer",
  run: "bash ci/widget-browsers.sh --import tsx ci/widget-consumer.mjs --all-browsers",
});
assert.equal(retirement.if, publicCheck.if);
assert(!retirement.env);
assert.equal(widget.jobs.publish["runs-on"], "ubuntu-24.04");
assert.deepEqual(widget.jobs.verify.outputs, {
  integrity: "${{ steps.consumer.outputs.integrity }}",
});
const prepareWidget =
  "bash ci/widget-browsers.sh --import tsx ci/widget-consumer.mjs --release";
const releaseConsumer = widget.jobs.verify.steps.findIndex(
  (s) => s.id === "consumer",
);
assert(releaseConsumer > 0);
assert.deepEqual(
  widget.jobs.verify.steps[releaseConsumer - 1],
  consumers[consumerIndex - 1],
);
assert.deepEqual(widget.jobs.verify.steps[releaseConsumer], {
  id: "consumer",
  run: prepareWidget,
  env: { WIDGET_V5_DIGEST: "${{ steps.guard.outputs.widgetDigest }}" },
});
assert.equal(acceptance.jobs.foundations.needs, "widget");
assert.equal(
  acceptance.jobs.widget.outputs.integrity,
  "${{ steps.consumer.outputs.integrity }}",
);
const evidence = acceptance.jobs.foundations.steps.find(
  (s) => s.id === "evidence",
);
assert.equal(
  evidence.env.WIDGET_INTEGRITY,
  "${{ needs.widget.outputs.integrity }}",
);
const receipt = acceptance.jobs.foundations.steps.find(
  (s) => s.with?.archive === false,
);
assert(receipt.uses.startsWith("actions/upload-artifact@") && !receipt.if);
assert.equal(
  receipt.with.path,
  "${{ runner.temp }}/widget-v5-${{ github.run_attempt }}.txt",
);
assert.equal(receipt.with["if-no-files-found"], "error");
const rehearsalStep = acceptance.jobs.foundations.steps.at(-1);
assert.equal(rehearsalStep.if, publicCheck.if);
assert.deepEqual(rehearsalStep.env, {
  WIDGET_INTEGRITY: "${{ needs.widget.outputs.integrity }}",
});
assert.equal(
  rehearsalStep.run.trim(),
  consumers[consumerIndex - 1].run + "\nbash ci/rehearse-widget.sh",
);
const prepareTest = read("ci/rehearse-widget.sh");
assert(prepareTest.includes("\n" + prepareWidget + "\n"));
assert.match(prepareTest, /checkArchive\(bytes, WIDGET_INTEGRITY\)/);
assert.match(
  prepareTest,
  /checkV5Receipt\(WIDGET_INTEGRITY, WIDGET_V5_DIGEST\)/,
);
assert.doesNotMatch(
  prepareTest,
  /npm publish|GH_TOKEN|GITHUB_TOKEN|NODE_AUTH_TOKEN/,
);
assert.equal(
  widget.jobs.publish.steps.at(-2).env.WIDGET_INTEGRITY,
  "${{ needs.verify.outputs.integrity }}",
);
assert.deepEqual(widget.jobs.publish.steps.at(-3).with, {
  name: "verified-widget",
  path: "${{ runner.temp }}/packed",
});
assert.equal(
  widget.jobs.verify.steps.at(-1).with.path,
  "${{ runner.temp }}/verified-widget/verified-widget.tgz",
);
assert.equal(widget.jobs.verify.steps.at(-1).with.name, "verified-widget");
assert.equal(widget.jobs.publish.environment, "widget-release");
assert.deepEqual(widget.jobs.publish.permissions, {
  ...guardPermissions,
  "id-token": "write",
});
assert.deepEqual(widget.jobs.verify.permissions, guardPermissions);
assert.deepEqual(
  widget.jobs.publish.steps.filter((s) => s.run).map((s) => s.run),
  [
    "node ci/release-source.mjs widget publish",
    "npm publish ./verified-widget.tgz --access public --provenance --ignore-scripts",
  ],
);
assert.doesNotMatch(
  JSON.stringify(widget),
  /secrets\.|NPM_TOKEN|NODE_AUTH_TOKEN/,
);
assert.equal(
  widget.jobs.publish.steps.at(-1)["working-directory"],
  "${{ runner.temp }}/packed",
);
for (const kind of ["widget", "server"]) {
  const reviewers = [188347438, 28001064].map((id) => ({
    type: "User",
    reviewer: { id },
  }));
  const environment = {
    name: kind + "-release",
    can_admins_bypass: false,
    protection_rules: [
      { type: "required_reviewers", reviewers, prevent_self_review: true },
    ],
    deployment_branch_policy: {
      protected_branches: false,
      custom_branch_policies: true,
    },
  };
  const allowed =
    kind === "server"
      ? [
          { type: "branch", name: "main" },
          { type: "tag", name: "server-v*" },
          { type: "tag", name: "server-pr10-edge-*" },
        ]
      : [{ type: "tag", name: "feedbackland-react@*" }];
  const refs = { total_count: allowed.length, branch_policies: allowed };
  checkEnvironment(kind, environment, refs);
  for (const can_admins_bypass of [true, undefined, null, "false"]) {
    assert.throws(
      () => checkEnvironment(kind, { ...environment, can_admins_bypass }, refs),
      /administrator bypass/,
    );
  }
  assert.throws(() =>
    checkEnvironment(
      kind,
      {
        ...environment,
        deployment_branch_policy: {
          protected_branches: true,
          custom_branch_policies: true,
        },
      },
      refs,
    ),
  );
  for (const prevent_self_review of [false, undefined]) {
    assert.throws(
      () =>
        checkEnvironment(
          kind,
          {
            ...environment,
            protection_rules: [
              { type: "required_reviewers", reviewers, prevent_self_review },
            ],
          },
          refs,
        ),
      /cannot approve/,
    );
  }
  assert.throws(() =>
    checkEnvironment(kind, { ...environment, protection_rules: [] }, refs),
  );
  assert.throws(() =>
    checkEnvironment(
      kind,
      { ...environment, deployment_branch_policy: null },
      refs,
    ),
  );
  assert.throws(() =>
    checkEnvironment(kind, environment, {
      ...refs,
      total_count: allowed.length + 1,
    }),
  );
  assert.throws(() =>
    checkEnvironment(kind, environment, {
      ...refs,
      branch_policies: [{ type: "branch", name: "*" }],
    }),
  );
  reviewers.push({ type: "User", reviewer: { id: 42 } });
  assert.throws(() => checkEnvironment(kind, environment, refs));
}
const readOnly = { contents: "read" };
for (const workflow of [acceptance, release, widget, access]) {
  assert.deepEqual(workflow.permissions, readOnly);
  for (const job of Object.values(workflow.jobs)) {
    if (workflow === acceptance)
      assert.deepEqual(job.permissions ?? readOnly, readOnly);
    for (const step of job.steps)
      if (step.uses) assert.match(step.uses, /@[a-f0-9]{40}$/);
  }
}
assert.deepEqual(release.on, {
  push: { branches: ["main"], tags: ["server-v*", "server-pr10-edge-*"] },
});
const { guard, build, publish } = release.jobs;
assert.deepEqual(Object.keys(access.on), ["push"]);
assert.deepEqual(access.on.push.branches, [branch]);
assert(!access.on.push.tags);
assert.deepEqual(Object.keys(access.jobs), ["access"]);
const probe = access.jobs.access;
assert.equal(
  probe.if,
  "github.repository == 'feedbackland/feedbackland' && github.ref_protected",
);
assert.deepEqual(probe.permissions, guard.permissions);
assert(!probe.environment && !probe.env && !probe.outputs);
assert.deepEqual(
  probe.steps.map((s) => s.uses ?? s.run),
  [guard.steps[0].uses, guard.steps[1].uses, "node ci/release-access.mjs"],
);
assert.equal(probe.steps[0].with["persist-credentials"], false);
assert.equal(probe.steps[1].with["package-manager-cache"], false);
assert.deepEqual(probe.steps[2].env, { GH_TOKEN: "${{ github.token }}" });
for (const job of [guard, widget.jobs.verify, acceptance.jobs.widget]) {
  const command =
    "npm audit --package-lock-only --include=dev --include=optional --workspaces --include-workspace-root --audit-level=low --ignore-scripts";
  const audits = job.steps.filter((step) => step.run === command);
  assert.equal(
    audits.length,
    1,
    "Rehearsal and publication must use the same release audit",
  );
  const [audit] = audits;
  assert(!audit["continue-on-error"] && !audit.env);
  if (job === acceptance.jobs.widget) {
    assert.equal(audit.if, publicCheck.if);
    assert(consumers.indexOf(audit) < consumerIndex);
  } else assert(!audit.if);
}
assert.deepEqual(guard.permissions, { ...guardPermissions, packages: "read" });
assert.deepEqual(build.permissions, { ...guardPermissions, packages: "write" });
assert.deepEqual(publish.permissions, {
  ...guardPermissions,
  packages: "write",
  "id-token": "write",
});
for (const [job, operation] of [
  [guard, "server guard"],
  [build, "server upload"],
  [widget.jobs.verify, "widget guard"],
  [widget.jobs.publish, "widget publish"],
]) {
  const step = job.steps.find(
    (s) => s.run === "node ci/release-source.mjs " + operation,
  );
  assert(step && !step.if && !step["continue-on-error"]);
  assert.equal(step.env.GH_TOKEN, "${{ github.token }}");
  const checkout = job.steps.find((s) =>
    s.uses?.startsWith("actions/checkout@"),
  );
  assert.equal(checkout.with["persist-credentials"], false);
  assert.equal(checkout.with["fetch-depth"], 0);
}
const write = build.steps.findIndex((s) => s.run?.includes("oras cp "));
assert.equal(
  build.steps[write - 1].run,
  "node ci/release-source.mjs server upload",
);
const index = read("ci/publish-server.sh");
assert.match(
  index,
  /oras manifest push[\s\S]+oras cp --to-oci-layout [\s\S]+release-layout\.mjs distribution [\s\S]+cosign sign --yes/,
);
assert.match(index, /--certificate-github-workflow-sha "\$GITHUB_SHA"/);
const baseline = read("ci/verify-published.sh");
assert.match(
  baseline,
  /cosign verify [\s\S]+--certificate-github-workflow-sha "\$source"[\s\S]+oras cp --to-oci-layout [\s\S]+release-layout\.mjs distribution [\s\S]+docker pull/,
);
for (const path of [index, baseline]) {
  assert.doesNotMatch(
    path,
    /--(?:tlog-upload|rekor-threshold|insecure-|key[ =])/,
  );
}
assert.match(
  index,
  /server publish\noras manifest push[\s\S]+cosign verify[\s\S]+release-source\.mjs server tag[\s\S]+oras tag /,
);
assert(
  publish.steps.some(
    (s) =>
      s.run?.includes("bash ci/publish-server.sh") &&
      s.env.GH_TOKEN === "${{ github.token }}",
  ),
);
assert.equal(build.needs, "guard");
assert.equal(publish.needs, "build");
for (const job of [build, publish])
  assert.equal(job.environment, "server-release");
assert.deepEqual(build.strategy.matrix.include, [
  { arch: "amd64", runner: "ubuntu-24.04" },
  { arch: "arm64", runner: "ubuntu-24.04-arm" },
]);
const native = acceptance.jobs["native-image"];
assert.equal(native.needs, "widget");
const dev = acceptance.jobs["development-boot"];
const harnessImage =
  "docker build --builder default --target docker_browsers -f ci/phase-six-runner.Dockerfile --tag feedbackland:docker-browsers .";
for (const job of [native, dev]) {
  assert.equal(job.steps[0].with["persist-credentials"], false);
  const script = job.steps.map((s) => s.run).join("\n");
  assert(script.includes(harnessImage + "\nbash ci/browser-harness.sh "));
}
assert(dev.steps.some((s) => s.run === "bash ci/browser-harness.sh dev"));
assert(
  native.steps.some((s) =>
    s.run?.includes('bash ci/browser-harness.sh cutover "$first" "$second"'),
  ),
);
assert(
  read("ci/lifecycle.sh").includes(
    'bash ci/browser-harness.sh cutover "$base" "$probe" "$mode"',
  ),
);
const harness = read("ci/browser-harness.sh");
assert.match(harness, /docker run --pull=never .*--network host/);
assert.match(harness, /feedbackland:docker-browsers node/);
assert.doesNotMatch(harness, /TOKEN|--env-file|DATABASE_URL|--privileged/);
assert.doesNotMatch(read("ci/widget-browsers.sh"), /docker\.sock/);
const host = native.steps.findIndex(
  (step) => step.with?.name === "target-widget-host",
);
assert(host >= 0);
assert.match(
  native.steps[host].uses,
  /^actions\/download-artifact@[0-9a-f]{40}$/,
);
assert.equal(native.steps[host].if, "matrix.arch == 'amd64'");
assert.equal(native.steps[host + 1].if, native.steps[host].if);
assert.equal(native.steps[host + 1].run, "bash ci/browser-harness.sh targets");
assert(
  native.steps.some(
    (step) => !step.if && step.run === "bash ci/rehearse-registry.sh",
  ),
);
assert.doesNotMatch(JSON.stringify([release, widget]), /rehearse-registry/);
const rehearsal = read("ci/rehearse-registry.sh");
assert.match(
  rehearsal,
  /--publish 127\.0\.0\.1::5000 registry:3@sha256:[a-f0-9]{64}/,
);
assert.doesNotMatch(
  rehearsal,
  /GH_TOKEN|GITHUB_TOKEN|ghcr\.io|oras login|release-source/,
);
const drills = native.steps.filter((step) =>
  step.run?.includes("ci/p13-operator.ts"),
);
assert.equal(drills.length, 1);
assert.equal(drills[0]["timeout-minutes"], 18);
assert.equal(
  native["timeout-minutes"],
  "${{ " + drills[0].if + " && 48 || 30 }}",
);
assert.equal(
  drills[0].if,
  [
    "github.event_name == 'push'",
    "matrix.arch == 'amd64'",
    "github.repository == 'feedbackland/feedbackland'",
    "github.ref_protected",
    "github.ref == 'refs/heads/" + branch + "'",
    "contains(github.event.head_commit.message, '[p13-drill]')",
  ].join(" && "),
);
assert.doesNotMatch(
  JSON.stringify(drills),
  /secrets\.|github\.token|id-token|--env-file|DATABASE_URL/,
);
assert.match(
  drills[0].run,
  /^npm run identity\s+npm run build -w feedbackland-react\s/m,
);
assert.match(drills[0].run, /ci\/p13-operator\.ts --temporary-neon\s*$/);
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
