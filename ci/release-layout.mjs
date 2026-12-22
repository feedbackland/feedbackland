// Use the very same checks before upload and on a fresh pull. Only read
// content-addressed blobs, never execute a downloaded image or extract a tar
// into the checkout. The caller verifies the registry and signature.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  digestPattern,
  distributionIndex,
  hex,
  manifestType,
  provenance,
  spdx,
  verifyChild,
  verifyRecord,
} from "./check-release-record.mjs";

function pathFor(dir, digest) {
  assert.match(digest, digestPattern);
  return join(dir, "blobs", "sha256", digest.slice(7));
}

export function blob(dir, descriptor) {
  const path = pathFor(dir, descriptor.digest);
  const bytes = readFileSync(path);
  assert.equal(bytes.length, descriptor.size, "Wrong OCI blob size");
  assert.equal(
    "sha256:" + hex(bytes),
    descriptor.digest,
    "Wrong OCI blob digest",
  );
  return { path, bytes };
}

function checkStatement(statement, digest, arch, commit) {
  const { _type, predicateType, predicate, subject } = statement;
  assert(
    [
      "https://in-toto.io/Statement/v0.1",
      "https://in-toto.io/Statement/v1",
    ].includes(_type),
  );
  assert(
    subject.some((s) => s.digest.sha256 === digest.slice(7)),
    "Attestation must name the exact Linux child",
  );
  if (predicateType === provenance) {
    const { internalParameters, externalParameters } =
      predicate.buildDefinition;
    assert.equal(internalParameters.builderPlatform, "linux/" + arch);
    assert.equal(
      externalParameters.request.args["build-arg:SOURCE_COMMIT"],
      commit,
      "BuildKit provenance must name the release source",
    );
  } else {
    assert.equal(predicateType, spdx);
    assert.match(predicate.spdxVersion, /^SPDX-2\.[0-9]+$/);
    assert(
      Array.isArray(predicate.packages) && predicate.packages.length > 0,
      "Empty SBOM",
    );
  }
  return predicateType;
}

// The final COPY ships the entire standalone snapshot in a single layer.
// Taking individual files from earlier layers could hide a deletion or a
// partial rebuild. Check the digest and size of every layer either way.
function application(dir, layers) {
  const paths = [
    "build-identity.json",
    ".next/BUILD_ID",
    ".next/required-server-files.json",
    ".next/server/server-reference-manifest.json",
    ".next/build-manifest.json",
  ];
  assert(layers.length > 0);
  let snapshot;
  for (const layer of layers) snapshot = blob(dir, layer).path;
  const entries = execFileSync("tar", ["-tf", snapshot], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  }).split("\n");
  const files = paths.map((name) => {
    const matches = entries.filter(
      (s) => s.replace(/^\.\//, "") === "app/" + name,
    );
    assert.equal(matches.length, 1, "Expected one copy of " + name);
    return execFileSync("tar", ["-xOf", snapshot, "--", matches[0]], {
      maxBuffer: 16 * 1024 * 1024,
    });
  });
  const identity = JSON.parse(files[0]);
  assert.equal(files[1].toString().trim(), identity.artifactId);
  assert.equal(JSON.parse(files[2]).config.deploymentId, identity.deploymentId);
  const {
    sourceCommit,
    sourceTreeHash,
    architecture,
    buildNonce,
    artifactId,
    deploymentId,
    version,
  } = identity;
  return {
    sourceCommit,
    sourceTreeHash,
    architecture,
    buildNonce,
    artifactId,
    deploymentId,
    version,
    actionManifestSha256: hex(files[3]),
    buildManifestSha256: hex(files[4]),
  };
}

export function inspectChild(dir, version, commit, arch, manifests) {
  const json = (entry) => JSON.parse(blob(dir, entry).bytes);
  const manifest = (entry) => {
    const data = json(entry);
    assert.equal(data.schemaVersion, 2);
    assert.equal(data.mediaType, manifestType);
    return data;
  };
  const [image, ...proofs] = manifests;
  const child = manifest(image);
  const config = json(child.config);
  assert.equal(config.os, "linux");
  assert.equal(config.architecture, arch);
  assert.equal(config.config.User, "node");
  assert.equal(config.config.WorkingDir, "/app");
  assert.deepEqual(config.config.Cmd, ["node", "server.js"]);
  const predicates = [];
  for (const entry of proofs) {
    const attestation = manifest(entry);
    if (attestation.subject !== undefined) {
      assert.equal(attestation.subject.digest, image.digest);
      assert.equal(attestation.subject.mediaType, image.mediaType);
      assert.equal(attestation.subject.size, image.size);
    }
    blob(dir, attestation.config);
    assert(attestation.layers.length > 0);
    for (const layer of attestation.layers) {
      assert.equal(layer.mediaType, "application/vnd.in-toto+json");
      const type = checkStatement(json(layer), image.digest, arch, commit);
      assert.equal(layer.annotations["in-toto.io/predicate-type"], type);
      predicates.push(type);
    }
  }
  const row = {
    platform: arch,
    indexDigest: "sha256:" + hex(distributionIndex(manifests)),
    manifests,
    childDigest: image.digest,
    configDigest: child.config.digest,
    ...application(dir, child.layers),
    predicates: predicates.sort(),
  };
  verifyChild(version, commit, row);
  return row;
}

export function verifyLayout(dir, version, record) {
  const raw = readFileSync(pathFor(dir, record.indexDigest));
  assert.equal(
    "sha256:" + hex(raw),
    record.indexDigest,
    "Wrong raw OCI index digest",
  );
  if (record.children) {
    verifyRecord(version, record, JSON.parse(raw));
  } else {
    // Per-platform rehearsal before the two native jobs are joined.
    assert(raw.equals(Buffer.from(distributionIndex(record.manifests))));
  }
  for (const child of record.children ?? [record]) {
    const inspected = inspectChild(
      dir,
      version,
      record.sourceCommit,
      child.platform,
      child.manifests,
    );
    assert.deepEqual(
      inspected,
      child,
      "OCI contents disagree with the release record for " + child.platform,
    );
  }
  return record.indexDigest;
}

if (import.meta.main) {
  const [mode, dir, version, file, ...extra] = process.argv.slice(2);
  assert(!extra.length);
  const record = JSON.parse(readFileSync(file));
  assert(["distribution", "native"].includes(mode));
  assert.equal(Array.isArray(record.children), mode === "distribution");
  const digest = verifyLayout(dir, version, record);
  console.error("Verified OCI layers, identity, SPDX and SLSA for " + digest);
}
