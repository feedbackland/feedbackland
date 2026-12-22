// Exercise a release sequence using a temporary local history, invented OCI
// metadata and the real store generator. No remotes, deployments or providers.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  classify,
  outcome,
  settingsEndpoint,
  targetBuild,
} from "../../ci/observe-cutover.mjs";
import { branch } from "../../ci/release-rules.mjs";
import { checkMeasurementSource } from "../../ci/measurement-source.mjs";
import {
  checkInstallationDocs,
  installedDocs,
} from "../../ci/installation-docs.mjs";

const hex = (text) => createHash("sha256").update(text).digest("hex");
const json = (value) => JSON.stringify(value, null, 2) + "\n";
const candidate = "1.0.0-rc.1",
  later = "1.0.0-rc.2",
  stable = "1.0.0";
function testRecord(sourceCommit, version) {
  const sourceTreeHash = hex("fixture");
  const children = ["amd64", "arm64"].map((platform) => {
    const architecture = platform === "amd64" ? "x64" : "arm64";
    const buildNonce = hex(platform).slice(0, 32);
    const artifactId = hex(
      [sourceCommit, sourceTreeHash, architecture, buildNonce].join(":"),
    );
    const childDigest = "sha256:" + hex(platform + sourceCommit);
    const row = {
      platform,
      sourceCommit,
      sourceTreeHash,
      architecture,
      buildNonce,
      artifactId,
      deploymentId: artifactId.slice(0, 32),
      actionManifestSha256: hex("actions" + platform),
      buildManifestSha256: hex("build" + platform),
      childDigest,
      version: version + "+" + artifactId.slice(0, 12),
      configDigest: "sha256:" + hex("config" + platform),
      predicates: [
        "https://slsa.dev/provenance/v1",
        "https://spdx.dev/Document",
      ],
      manifests: [
        {
          size: 100,
          mediaType: "application/vnd.oci.image.manifest.v1+json",
          platform: { os: "linux", architecture: platform },
          digest: childDigest,
        },
        {
          size: 80,
          mediaType: "application/vnd.oci.image.manifest.v1+json",
          digest: "sha256:" + hex("proof" + platform),
          platform: { os: "unknown", architecture: "unknown" },
          annotations: {
            "vnd.docker.reference.type": "attestation-manifest",
            "vnd.docker.reference.digest": childDigest,
          },
        },
      ],
    };
    return {
      ...row,
      indexDigest:
        "sha256:" +
        hex(
          JSON.stringify({
            schemaVersion: 2,
            mediaType: "application/vnd.oci.image.index.v1+json",
            manifests: row.manifests,
          }),
        ),
    };
  });
  const index = {
    schemaVersion: 2,
    mediaType: "application/vnd.oci.image.index.v1+json",
    manifests: children.flatMap((child) => child.manifests),
  };
  return {
    sourceCommit,
    indexDigest: "sha256:" + hex(JSON.stringify(index)),
    children,
  };
}

async function observationContracts(previous, next) {
  const origin = "https://board.example.test";
  assert.equal(settingsEndpoint(origin + "/").href, origin + "/api/settings");
  for (const raw of [
    origin.replace("https:", "http:"),
    origin + "/admin",
    origin + "?query",
    origin + "#fragment",
    "https://user@board.example.test",
    "https://user:secret@board.example.test",
  ])
    assert.throws(() => settingsEndpoint(raw));
  const read = (file) =>
    file === "deploy/releases/" + candidate + ".json"
      ? json(previous)
      : file === "deploy/releases/" + stable + ".json"
        ? json(next)
        : assert.fail();
  const from = targetBuild(candidate, "amd64", read);
  const to = targetBuild(stable, "amd64", read);
  const other = targetBuild(stable, "arm64", read);
  assert.throws(() => targetBuild(candidate, "linux", read));
  assert.throws(() => targetBuild("../1.0.0", "amd64", read));
  assert.throws(() => targetBuild(stable, "amd64", () => json(previous)));
  const spoofed = structuredClone(next);
  spoofed.children[0].artifactId = "a".repeat(64);
  assert.throws(() => targetBuild(stable, "amd64", () => json(spoofed)));
  const current = {
    version: to.version,
    buildIdentity: to.identity,
    appUrl: origin,
    isSetupComplete: true,
  };
  const reply = (value, statusCode = 200, cache = "no-store") => {
    const data = Buffer.from(value);
    const stream = [data.subarray(0, 10), data.subarray(10)];
    return classify(
      Object.assign(stream, {
        statusCode,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": cache,
        },
      }),
      origin,
      from,
      to,
    );
  };
  assert.equal(await reply(json(current)), "next");
  assert.equal(
    await reply(
      json({ ...current, buildIdentity: from.identity, version: from.version }),
    ),
    "previous",
  );
  for (const copy of [
    { ...current, appUrl: "https://another.example.test" },
    { ...current, isSetupComplete: false },
    null,
  ])
    assert.equal(await reply(json(copy)), "invalid");
  for (const copy of [
    { ...current, buildIdentity: from.identity },
    { ...current, version: from.version },
    { ...current, buildIdentity: other.identity, version: other.version },
  ])
    assert.equal(await reply(json(copy)), "unknown");
  assert.equal(await reply(json(current), 200, "public"), "invalid");
  assert.equal(await reply("malformed"), "invalid");
  assert.equal(await reply(json(current) + " ".repeat(65536)), "invalid");
  assert.equal(await reply("", 302), "http-302");
  const a = ["previous", "previous", "previous"],
    b = ["next", "next", "next"];
  assert.equal(outcome([...a, ...b]), "ordered samples");
  for (const rows of [a, b, [...a, "next"], ["previous", ...b]])
    assert.equal(outcome(rows), "insufficient observations");
  for (const bad of ["unknown", "invalid"])
    assert.equal(outcome([...a, bad, ...b]), "unverified response");
  for (const bad of ["http-503", "http-302", "unavailable"])
    assert.equal(outcome([...a, bad, ...b]), "interrupted");
  assert.equal(
    outcome([...a, "next", "unavailable", "previous", ...b]),
    "reversion",
  );
}

function buttonContracts(record) {
  installedDocs();
  const frozen =
    "https://render.com/deploy?repo=https://github.com/feedbackland/feedbackland/tree/render-v1";
  const template = "https://railway.com/new/template/FixtureOnly";
  const source =
    "```bash\ngit clone --branch " +
    branch +
    " https://github.com/feedbackland/feedbackland.git\ncd feedbackland\ndocker build --tag feedbackland:dev .\nFEEDBACKLAND_IMAGE=feedbackland:dev docker compose -p feedbackland-demo up\n```";
  const heading = "## Run it with Docker\n";
  const tagged = source.replace(branch, "server-v1.0.0");
  const pull = tagged.replace(
    /docker build[\s\S]*? up\n/,
    "docker compose pull && docker compose up -d\n",
  );
  const readme =
    pull +
    "\n## Hosting\nReview costs and backup limits.\n" +
    "[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](" +
    frozen +
    ")\n" +
    "[![Deploy on Railway](https://railway.com/button.svg)](" +
    template +
    ")";
  const release = {
    readme,
    guide: heading + pull,
    version: stable,
    record,
    targets: "Public Railway template: " + template,
  };
  const pending = {
    readme: source,
    guide: source,
    version: candidate,
    record: null,
    targets: "Pending both walks",
  };
  assert.equal(checkInstallationDocs(pending), "source");
  const preTag = {
    ...pending,
    version: stable,
    readme: tagged,
    guide: heading + tagged,
  };
  assert.equal(checkInstallationDocs(preTag), "source");
  assert.equal(
    checkInstallationDocs({ ...release, readme: pull, targets: "" }),
    "image",
  );
  assert.equal(
    checkInstallationDocs({ ...release, published: true }),
    "published",
  );
  for (const predicates of [
    "https://spdx.dev/Document",
    [
      "https://example.invalid/https://spdx.dev/Document",
      "https://slsa.dev/provenance/v1",
    ],
    ["https://spdx.dev/Document", "https://slsa.dev/provenance/v1/other"],
    ["https://spdx.dev/Document", null],
  ]) {
    const mutated = structuredClone(record);
    mutated.children[0].predicates = predicates;
    assert.throws(() => checkInstallationDocs({ ...release, record: mutated }));
  }
  for (const bad of [
    {
      ...pending,
      readme: source.replace("--branch " + branch + " ", ""),
    },
    { ...pending, guide: source.replace(branch, "main") },
    { ...preTag, readme: source },
    { ...preTag, guide: heading + pull },
    { ...release, guide: pull },
    { ...release, guide: heading + tagged },
    { ...release, readme: readme.replace("--branch server-v1.0.0 ", "") },
    { ...release, readme: readme.replace("server-v1.0.0", "main") },
    { ...release, guide: heading + pull.replace("server-v1.0.0", "v1.0.0") },
    {
      ...release,
      guide: heading + pull.replace("server-v1.0.0", "server-v1.0.1"),
    },
    {
      ...release,
      guide:
        heading +
        pull.replace("cd feedbackland", "cd feedbackland\ngit switch main"),
    },
    { ...pending, published: true },
    { ...pending, guide: pull },
    { ...pending, readme: source + "\n" + frozen },
    { ...pending, readme: source + "\n" + template },
    { ...release, record: null },
    { ...release, record: { ...record, indexDigest: "wrong" } },
    { ...release, targets: "Pending both walks" },
    { ...release, readme: source },
    { ...release, targets: release.targets.replace("FixtureOnly", "Other") },
    { ...release, readme: readme.replace("render-v1", "main") },
    { ...release, readme: readme.replace("costs", "details") },
    { ...release, readme: readme.replace("backup", "service") },
    { ...release, readme: readme + "\n" + template },
    {
      ...release,
      readme: readme.replace("railway.com/new", "railway.com.evil.invalid/new"),
    },
  ])
    assert.throws(() => checkInstallationDocs(bad));
}

const cwd = mkdtempSync(join(tmpdir(), "pr10-progression-"));
const run = (bin, args) =>
  execFileSync(bin, args, {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
    env: {
      PATH: process.env.PATH,
      HOME: cwd,
      GIT_CONFIG_NOSYSTEM: "1",
      SYSTEMROOT: process.env.SYSTEMROOT,
    },
  }).trim();
const git = (...args) => run("git", args);
const put = (path, text) => {
  const dest = join(cwd, path);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, text);
};
const read = (path) => readFileSync(join(cwd, path), "utf8");
const generate = () =>
  run(process.execPath, [
    "--import",
    import.meta.resolve("tsx"),
    resolve("scripts/gen-wrappers.ts"),
    "--write",
  ]);
const commit = () => {
  git("add", "--all");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "-qm",
    "fixture",
  );
  return git("rev-parse", "HEAD");
};
const promote = (version) => {
  put("package.json", json({ name: "feedbackland", version }));
  put(
    "package-lock.json",
    json({
      version,
      packages: { "": { version }, dependency: { version: "2.0.0" } },
    }),
  );
  if (version !== stable) {
    const ref = "ghcr.io/feedbackland/feedbackland:" + version;
    put("deploy/render-rc.yaml", "url: " + ref + "\n");
    put("deploy/railway/TEMPLATE.md", "Use " + ref + "\n");
  }
  generate();
};
try {
  git("init", "-q");
  for (const f of ["app/icon.svg", "compose.yml"])
    put(f, readFileSync(f, "utf8"));
  promote(candidate);
  const measured = commit();
  const verify = (target) => checkMeasurementSource(measured, target, cwd);
  const edge = "deploy/releases/pr10-edge.json";
  put(edge, json(testRecord(measured, candidate)));
  const withEdge = commit();
  assert.throws(() => verify(withEdge)); // Missing tag
  git("tag", "server-pr10-edge-" + measured, measured);
  verify(withEdge);
  assert.throws(() => checkMeasurementSource(withEdge, measured, cwd));
  git("tag", "server-v" + candidate, withEdge);
  put(
    "deploy/releases/" + candidate + ".json",
    json(testRecord(withEdge, candidate)),
  );
  const baseline = commit();
  verify(baseline);
  promote(later);
  const rc2 = commit();
  verify(rc2);
  git("tag", "server-v" + later, rc2);
  put("deploy/releases/" + later + ".json", json(testRecord(rc2, later)));
  promote(stable);
  const release = commit();
  verify(release);
  const record = testRecord(release, stable);
  git("tag", "server-v" + stable, release);
  put("deploy/releases/" + stable + ".json", json(record));
  generate();
  const published = commit();
  verify(published);
  checkMeasurementSource(release, published, cwd);
  buttonContracts(record);
  await observationContracts(testRecord(withEdge, candidate), record);
  const reject = (change) => {
    git("switch", "--detach", "-q", published);
    change();
    assert.throws(() => verify(commit()));
  };
  for (const file of [
    "package.json",
    "package-lock.json",
    "deploy/easypanel/index.ts",
    "deploy/easypanel/meta.yaml",
    "deploy/easypanel/assets/logo.svg",
    "deploy/railway/TEMPLATE.md",
    "deploy/render-rc.yaml",
    "deploy/casaos/docker-compose.yml",
    edge,
  ]) {
    reject(() => put(file, read(file) + "\n"));
  }
  for (const file of [
    "lib/llm/client.ts",
    "scripts/fixtures/labels.json",
    "scripts/measure-ai.ts",
    "deploy/releases/other.json",
    "deploy/other/REVIEW.md",
    "ci/new.mjs",
    ".github/workflows/ci.yml",
    "Dockerfile",
    "new\nfile.ts",
  ])
    reject(() => put(file, "changed\n"));
  reject(() =>
    put(
      "package-lock.json",
      read("package-lock.json").replace("2.0.0", "2.1.0"),
    ),
  );
  reject(() =>
    put(
      "deploy/releases/" + stable + ".json",
      json({ ...record, indexDigest: "wrong" }),
    ),
  );
  reject(() =>
    put(
      "deploy/releases/" + candidate + ".json",
      json(testRecord(measured, candidate)),
    ),
  );
  // Still structurally valid with the same index and matching tag, but this
  // changes an already recorded configuration digest.
  const changed = testRecord(measured, candidate);
  changed.children[0].configDigest = "sha256:" + hex("replaced");
  reject(() => put(edge, json(changed)));
  reject(() =>
    put(
      "deploy/easypanel/index.ts",
      read("deploy/easypanel/index.ts").replace(
        record.indexDigest,
        "sha256:" + hex("other"),
      ),
    ),
  );
  console.log(
    "PASS private edge, two RCs, stable, seven generated wrappers, installation links and rejection cases",
  );
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
