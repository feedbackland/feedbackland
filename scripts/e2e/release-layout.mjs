// Build a small two-platform OCI graph, including standalone snapshots. The
// native jobs exercise the same reader with real BuildKit layers and proofs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  distributionIndex,
  hex,
  manifestType,
  provenance,
  spdx,
} from "../../ci/check-release-record.mjs";
import { inspectChild, verifyLayout } from "../../ci/release-layout.mjs";

const dir = mkdtempSync(join(tmpdir(), "oci-layout-"));
const version = "1.0.0-rc.1";
const sourceCommit = "a".repeat(40);
const path = (digest) => join(dir, "blobs/sha256", digest.slice(7));
function store(mediaType, data) {
  const raw = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
  const digest = "sha256:" + hex(raw);
  writeFileSync(path(digest), raw);
  return { mediaType, digest, size: raw.length };
}
function manifest(config, layers, platform, subject) {
  return {
    ...store(manifestType, {
      schemaVersion: 2,
      mediaType: manifestType,
      config,
      layers,
      subject,
    }),
    platform,
  };
}
function child(arch) {
  const architecture = arch === "amd64" ? "x64" : "arm64";
  const buildNonce = hex(arch).slice(0, 32);
  const sourceTreeHash = hex("tree");
  const artifactId = hex(
    [sourceCommit, sourceTreeHash, architecture, buildNonce].join(":"),
  );
  const deploymentId = artifactId.slice(0, 32);
  const app = join(dir, "app");
  mkdirSync(join(app, ".next/server"), { recursive: true });
  writeFileSync(
    join(app, "build-identity.json"),
    JSON.stringify({
      sourceCommit,
      sourceTreeHash,
      buildNonce,
      artifactId,
      deploymentId,
      architecture,
      version: version + "+" + artifactId.slice(0, 12),
    }),
  );
  writeFileSync(join(app, ".next/BUILD_ID"), artifactId);
  writeFileSync(
    join(app, ".next/required-server-files.json"),
    JSON.stringify({ config: { deploymentId } }),
  );
  writeFileSync(
    join(app, ".next/server/server-reference-manifest.json"),
    JSON.stringify({ arch }),
  );
  writeFileSync(join(app, ".next/build-manifest.json"), "{}");
  const layer = store(
    "application/vnd.oci.image.layer.v1.tar+gzip",
    execFileSync("tar", ["-czf", "-", "app"], { cwd: dir }),
  );
  const config = store("application/vnd.oci.image.config.v1+json", {
    architecture: arch,
    os: "linux",
    config: { User: "node", WorkingDir: "/app", Cmd: ["node", "server.js"] },
  });
  const image = manifest(config, [layer], { architecture: arch, os: "linux" });
  function proof(change = () => {}, subject = image.digest) {
    const layers = [provenance, spdx].map((predicateType) => {
      const statement = {
        _type: "https://in-toto.io/Statement/v1",
        predicateType,
        subject: [{ digest: { sha256: image.digest.slice(7) } }],
        predicate:
          predicateType === provenance
            ? {
                buildDefinition: {
                  externalParameters: {
                    request: {
                      args: { "build-arg:SOURCE_COMMIT": sourceCommit },
                    },
                  },
                  internalParameters: { builderPlatform: "linux/" + arch },
                },
              }
            : { spdxVersion: "SPDX-2.3", packages: [{ name: "fixture" }] },
      };
      change(statement);
      return {
        ...store("application/vnd.in-toto+json", statement),
        annotations: { "in-toto.io/predicate-type": predicateType },
      };
    });
    return {
      ...manifest(
        store("application/vnd.oci.image.config.v1+json", {}),
        layers,
        { architecture: "unknown", os: "unknown" },
        { digest: subject, mediaType: image.mediaType, size: image.size },
      ),
      annotations: {
        "vnd.docker.reference.digest": image.digest,
        "vnd.docker.reference.type": "attestation-manifest",
      },
    };
  }
  const inspect = (attestation) =>
    inspectChild(dir, version, sourceCommit, arch, [image, attestation]);
  for (const change of [
    (s) => (s.subject[0].digest.sha256 = hex("other")),
    (s) =>
      s.predicate.buildDefinition &&
      (s.predicate.buildDefinition.internalParameters.builderPlatform =
        "linux/other"),
    (s) =>
      s.predicate.buildDefinition &&
      (s.predicate.buildDefinition.externalParameters.request.args = {}),
    (s) => s.predicate.packages && (s.predicate.packages = []),
    (s) => (s.predicateType = "https://example.invalid/provenance"),
  ]) {
    const changed = proof(change);
    assert.throws(() => inspect(changed));
  }
  const unrelated = proof(undefined, "sha256:" + hex("unrelated child"));
  assert.throws(() => inspect(unrelated));
  return inspect(proof());
}

try {
  mkdirSync(join(dir, "blobs/sha256"), { recursive: true });
  const children = ["amd64", "arm64"].map(child);
  const bytes = distributionIndex(children.flatMap((c) => c.manifests));
  const record = {
    sourceCommit,
    indexDigest: "sha256:" + hex(bytes),
    children,
  };
  writeFileSync(path(record.indexDigest), bytes);
  assert.equal(verifyLayout(dir, version, record), record.indexDigest);
  for (const field of [
    "artifactId",
    "deploymentId",
    "configDigest",
    "indexDigest",
    "actionManifestSha256",
    "buildManifestSha256",
  ]) {
    const changed = structuredClone(record);
    changed.children[1][field] =
      (field.endsWith("Digest") ? "sha256:" : "") + hex("wrong");
    assert.throws(() => verifyLayout(dir, version, changed));
  }
  const [image, proof] = children[0].manifests;
  const read = (d) => JSON.parse(readFileSync(path(d.digest)));
  for (const d of [
    record.indexDigest,
    image.digest,
    read(image).config.digest,
    read(image).layers[0].digest,
    proof.digest,
    read(proof).config.digest,
    ...read(proof).layers.map((l) => l.digest),
  ]) {
    const saved = readFileSync(path(d));
    const changed = Buffer.from(saved);
    changed[0] ^= 1;
    writeFileSync(path(d), changed);
    assert.throws(() => verifyLayout(dir, version, record), /digest/);
    writeFileSync(path(d), saved);
  }
  writeFileSync(path(record.indexDigest), bytes + "\n");
  assert.throws(
    () => verifyLayout(dir, version, record),
    /raw OCI index digest/,
  );
  console.log(
    "Verified both OCI children and rejected changed layers, identities and proofs",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
