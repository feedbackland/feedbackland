// Read-only consumer. No GitHub token, npm login, installation scripts or OIDC.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkArchive,
  checkWidgetLinks,
  v5Receipt,
} from "./check-widget-release.mjs";
import { repositoryId } from "./release-acceptance.mjs";

const registry = "https://registry.npmjs.org/";
const slsa = "https://slsa.dev/provenance/v1";
const publish =
  "https://github.com/npm/attestation/tree/main/specs/publish/v0.1";

export function widgetSource(env, version) {
  assert.match(version, /^3\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.equal(env.GITHUB_REPOSITORY, "feedbackland/feedbackland");
  assert.equal(env.GITHUB_REPOSITORY_ID, String(repositoryId));
  assert.equal(env.GITHUB_REPOSITORY_OWNER_ID, "188347438");
  assert.equal(env.GITHUB_REF, "refs/tags/feedbackland-react@" + version);
  assert.equal(env.GITHUB_EVENT_NAME, "push");
  assert.match(env.GITHUB_SHA, /^[a-f0-9]{40}$/);
  for (const id of [env.GITHUB_RUN_ID, env.PUBLISH_ATTEMPT])
    assert.match(id, /^[1-9]\d*$/);
  v5Receipt(env.WIDGET_INTEGRITY);
  return {
    name: "feedbackland-react",
    version,
    integrity: env.WIDGET_INTEGRITY,
    repository: "https://github.com/" + env.GITHUB_REPOSITORY,
    repoId: env.GITHUB_REPOSITORY_ID,
    ownerId: env.GITHUB_REPOSITORY_OWNER_ID,
    ref: env.GITHUB_REF,
    sha: env.GITHUB_SHA,
    path: ".github/workflows/release-widget.yml",
    run: env.GITHUB_RUN_ID,
    attempt: env.PUBLISH_ATTEMPT,
  };
}

// Read the *verified* bundles from npm, never an independent unsigned copy
// of their statements. npm validates Sigstore and the package subject. Bind
// that subject to the archive tested in V5 and to this particular publication.
export function checkProvenance(audit, source) {
  const {
    name,
    version,
    integrity,
    repository,
    repoId,
    ownerId,
    ref,
    sha,
    path,
    run,
    attempt,
  } = source;
  const spec = name + "@" + version;
  assert.deepEqual(audit.invalid, []);
  assert.deepEqual(audit.missing, []);
  const matches = audit.verified.filter(
    (item) => item.location === "node_modules/" + name,
  );
  assert.equal(matches.length, 1, "Expected verified npm attestations");
  const [verified] = matches;
  assert.equal(verified.name, name);
  assert.equal(verified.version, version);
  assert.equal(verified.registry, registry);
  assert.equal(
    verified.attestations.url,
    registry + "-/npm/v1/attestations/" + spec,
  );
  const items = verified.attestationBundles;
  assert.deepEqual(items.map((item) => item.predicateType).sort(), [
    publish,
    slsa,
  ]);
  const digest = Buffer.from(integrity.slice(7), "base64").toString("hex");
  let bundle;
  for (const item of items) {
    const envelope = item.bundle.dsseEnvelope;
    assert.equal(envelope.payloadType, "application/vnd.in-toto+json");
    const statement = JSON.parse(
      Buffer.from(envelope.payload, "base64").toString("utf8"),
    );
    assert.deepEqual(statement.subject, [
      { name: "pkg:npm/" + spec, digest: { sha512: digest } },
    ]);
    assert.equal(statement.predicateType, item.predicateType);
    if (item.predicateType === publish) {
      assert.deepEqual(statement.predicate, {
        name,
        version,
        registry: registry.slice(0, -1),
      });
      continue;
    }
    assert.equal(statement._type, "https://in-toto.io/Statement/v1");
    const { buildDefinition, runDetails } = statement.predicate;
    assert.equal(
      buildDefinition.buildType,
      "https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1",
    );
    assert.deepEqual(buildDefinition.externalParameters.workflow, {
      repository,
      ref,
      path,
    });
    assert.deepEqual(buildDefinition.internalParameters.github, {
      event_name: "push",
      repository_id: repoId,
      repository_owner_id: ownerId,
    });
    assert.deepEqual(buildDefinition.resolvedDependencies, [
      { uri: "git+" + repository + "@" + ref, digest: { gitCommit: sha } },
    ]);
    assert.equal(
      runDetails.builder.id,
      "https://github.com/actions/runner/github-hosted",
    );
    assert.equal(
      runDetails.metadata.invocationId,
      repository + "/actions/runs/" + run + "/attempts/" + attempt,
    );
    bundle = item.bundle;
  }
  return { bundle, digest };
}

export function readRegistry(source, { signatureOnly = false } = {}) {
  const { name, version, integrity, repository, path, ref, sha } = source;
  const spec = name + "@" + version;
  const cwd = mkdtempSync(join(tmpdir(), "widget-registry-"));
  const options = {
    cwd,
    env: {
      PATH: process.env.PATH,
      HOME: cwd,
      NPM_CONFIG_REGISTRY: registry,
      NPM_CONFIG_USERCONFIG: join(cwd, "empty.npmrc"),
      NPM_CONFIG_IGNORE_SCRIPTS: "true",
      NPM_CONFIG_FUND: "false",
      NPM_CONFIG_UPDATE_NOTIFIER: "false",
    },
    maxBuffer: 16 * 1024 * 1024,
    timeout: 120_000,
    encoding: "utf8",
  };
  const npm = (...args) =>
    JSON.parse(
      execFileSync("npm", [...args, "--json", "--ignore-scripts"], options),
    );
  try {
    writeFileSync(join(cwd, "package.json"), '{"private":true}');
    const metadata = npm(
      "view",
      spec,
      "name",
      "version",
      "homepage",
      "bugs",
      "repository",
      "dist",
    );
    if (name === "feedbackland-react" && !signatureOnly)
      checkWidgetLinks(metadata, version);
    const { dist } = metadata;
    const filename = name + "-" + version + ".tgz";
    assert.equal(dist.tarball, registry + name + "/-/" + filename);
    assert.equal(dist.integrity, integrity);
    assert(dist.signatures?.length, "Missing npm registry signature");
    npm("pack", spec);
    checkArchive(readFileSync(join(cwd, filename)), integrity);
    npm("install", "--no-audit", "--save-exact", spec);
    const lock = JSON.parse(
      readFileSync(join(cwd, "package-lock.json"), "utf8"),
    );
    const installed = lock.packages["node_modules/" + name];
    assert.equal(installed.version, version);
    assert.equal(installed.resolved, dist.tarball);
    assert.equal(installed.integrity, integrity);
    const audit = npm("audit", "signatures", "--include-attestations");
    assert.deepEqual(audit.invalid, []);
    assert.deepEqual(audit.missing, []);
    if (signatureOnly) {
      assert.equal(spec, "feedbackland-react@2.12.1");
      console.log(
        "PASS public npm archive and registry signatures",
        spec,
        integrity,
      );
      return;
    }
    const { bundle, digest } = checkProvenance(audit, source);
    writeFileSync(join(cwd, "provenance.json"), JSON.stringify(bundle));
    // Check who signed the claims too. Pin the Fulcio identity and issuer
    // independently of the fields asserted inside the signed statement.
    execFileSync(
      "cosign",
      [
        "verify-blob-attestation",
        "--bundle",
        "provenance.json",
        "--type",
        "slsaprovenance1",
        "--digest",
        digest,
        "--digestAlg",
        "sha512",
        "--certificate-identity",
        repository + "/" + path + "@" + ref,
        "--certificate-oidc-issuer",
        "https://token.actions.githubusercontent.com",
        "--certificate-github-workflow-sha",
        sha,
      ],
      options,
    );
    console.log(
      "PASS public npm archive, signatures and workflow provenance",
      spec,
      integrity,
      sha,
      ref,
      source.run,
      source.attempt,
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  assert.equal(process.argv.length, 2);
  const { version } = JSON.parse(
    readFileSync("feedbackland-react/package.json", "utf8"),
  );
  readRegistry(widgetSource(process.env, version));
}
