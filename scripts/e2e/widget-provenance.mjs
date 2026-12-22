// Offline statement tests. npm and cosign verify the actual signatures during
// the optional public rehearsal and after an authorized publication.
import assert from "node:assert/strict";
import { checkWidgetLinks } from "../../ci/check-widget-release.mjs";
import {
  widgetSource,
  checkProvenance,
} from "../../ci/verify-widget-registry.mjs";

const version = "3.0.0";
const name = "feedbackland-react";
const spec = name + "@" + version;
const env = {
  GITHUB_REPOSITORY: "feedbackland/feedbackland",
  GITHUB_REPOSITORY_ID: "887921535",
  GITHUB_REPOSITORY_OWNER_ID: "188347438",
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF: "refs/tags/" + spec,
  GITHUB_SHA: "a".repeat(40),
  GITHUB_RUN_ID: "110",
  GITHUB_RUN_ATTEMPT: "3", // Only the readback ran again
  PUBLISH_ATTEMPT: "2",
  WIDGET_INTEGRITY: "sha512-" + Buffer.alloc(64, 7).toString("base64"),
};
const source = widgetSource(env, version);
assert.equal(source.attempt, "2");
assert.throws(() => widgetSource(env, "2.12.1"));
for (const field of Object.keys(env).filter(
  (key) => key !== "GITHUB_RUN_ATTEMPT",
))
  assert.throws(
    () => widgetSource({ ...env, [field]: "" }, version),
    undefined,
    field,
  );
const registry = "https://registry.npmjs.org";
const repository = "https://github.com/feedbackland/feedbackland";
const links = {
  name,
  version,
  homepage: repository + "/blob/" + spec + "/feedbackland-react/README.md",
  bugs: { url: repository + "/issues" },
  repository: {
    type: "git",
    url: "git+" + repository + ".git",
    directory: name,
  },
};
checkWidgetLinks(links, version);
for (const patch of [
  { homepage: repository + "/tree/main/feedbackland-react#readme" },
  { homepage: links.homepage.replace("3.0.0", "3.0.1") },
  { homepage: links.homepage.replace("/blob/", ".example.test/blob/") },
  { homepage: links.homepage.replace("README.md", "package.json") },
  { bugs: { url: repository + "-react/issues" } },
  { repository: { ...links.repository, directory: "." } },
  {
    repository: {
      ...links.repository,
      url: "git+" + repository + "-react.git",
    },
  },
  { name: "unrelated" },
  { version: "3.0.1" },
])
  assert.throws(() => checkWidgetLinks({ ...links, ...patch }, version));
const path = ".github/workflows/release-widget.yml";
const ref = env.GITHUB_REF;
const sha512 = "07".repeat(64);
const subject = [{ name: "pkg:npm/" + spec, digest: { sha512 } }];
const published = {
  _type: "https://in-toto.io/Statement/v0.1",
  predicateType:
    "https://github.com/npm/attestation/tree/main/specs/publish/v0.1",
  subject,
  predicate: { name, version, registry },
};
const provenance = {
  _type: "https://in-toto.io/Statement/v1",
  predicateType: "https://slsa.dev/provenance/v1",
  subject,
  predicate: {
    buildDefinition: {
      buildType:
        "https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1",
      externalParameters: { workflow: { ref, repository, path } },
      internalParameters: {
        github: {
          event_name: "push",
          repository_id: "887921535",
          repository_owner_id: "188347438",
        },
      },
      resolvedDependencies: [
        {
          uri: "git+" + repository + "@" + ref,
          digest: { gitCommit: env.GITHUB_SHA },
        },
      ],
    },
    runDetails: {
      builder: { id: "https://github.com/actions/runner/github-hosted" },
      metadata: { invocationId: repository + "/actions/runs/110/attempts/2" },
    },
  },
};
function wrap(statement) {
  return {
    predicateType: statement.predicateType,
    bundle: {
      dsseEnvelope: {
        payloadType: "application/vnd.in-toto+json",
        payload: Buffer.from(JSON.stringify(statement)).toString("base64"),
      },
    },
  };
}
const record = {
  name,
  version,
  location: "node_modules/" + name,
  registry: registry + "/",
  attestations: { url: registry + "/-/npm/v1/attestations/" + spec },
  attestationBundles: [wrap(published), wrap(provenance)],
};
const audit = { invalid: [], missing: [], verified: [record] };
assert.deepEqual(checkProvenance(audit, source), {
  bundle: record.attestationBundles[1].bundle,
  digest: sha512,
});
for (const invalid of [
  { invalid: [{}] },
  { missing: [{}] },
  { verified: [] },
  { verified: [record, record] },
  ...[
    { version: "3.0.1" },
    { registry: "https://unrelated.invalid/" },
    {
      attestations: {
        url: registry + "/-/npm/v1/attestations/" + name + "@3.0.1",
      },
    },
    { attestationBundles: [wrap(published)] },
    { attestationBundles: [wrap(provenance), wrap(provenance)] },
    {
      attestationBundles: [
        wrap({
          ...published,
          predicate: { ...published.predicate, name: "other" },
        }),
        wrap(provenance),
      ],
    },
  ].map((item) => ({ verified: [{ ...record, ...item }] })),
])
  assert.throws(() => checkProvenance({ ...audit, ...invalid }, source));

for (const [field, value] of [
  ["_type", "legacy"],
  ["predicateType", "unsigned"],
  ["subject.0.digest.sha512", "00".repeat(64)],
  ["subject.0.name", "pkg:npm/other@3.0.0"],
  [
    "predicate.buildDefinition.externalParameters.workflow.repository",
    repository + "-react",
  ],
  [
    "predicate.buildDefinition.externalParameters.workflow.path",
    ".github/workflows/release.yml",
  ],
  [
    "predicate.buildDefinition.externalParameters.workflow.ref",
    "refs/heads/main",
  ],
  [
    "predicate.buildDefinition.internalParameters.github.event_name",
    "pull_request",
  ],
  ["predicate.buildDefinition.internalParameters.github.repository_id", "123"],
  [
    "predicate.buildDefinition.internalParameters.github.repository_owner_id",
    "42",
  ],
  [
    "predicate.buildDefinition.resolvedDependencies.0.uri",
    "git+" + repository + "@refs/heads/main",
  ],
  [
    "predicate.buildDefinition.resolvedDependencies.0.digest.gitCommit",
    "b".repeat(40),
  ],
  ["predicate.runDetails.builder.id", "self-hosted"],
  [
    "predicate.runDetails.metadata.invocationId",
    repository + "/actions/runs/110/attempts/3",
  ],
]) {
  const change = structuredClone(provenance);
  const fields = field.split(".");
  const key = fields.pop();
  fields.reduce((obj, k) => obj[k], change)[key] = value;
  const item = wrap(change);
  item.predicateType = provenance.predicateType;
  const verified = [{ ...record, attestationBundles: [wrap(published), item] }];
  assert.throws(
    () => checkProvenance({ ...audit, verified }, source),
    undefined,
    field,
  );
}
console.log(
  "Widget registry subject, workflow, invocation and provenance contracts passed",
);
