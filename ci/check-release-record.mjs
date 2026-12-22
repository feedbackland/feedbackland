// Metadata checks shared by publication, measurement eligibility, install
// docs and store generation. Registry bytes are checked in release-layout.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const hex = (data) => createHash("sha256").update(data).digest("hex");
export const indexType = "application/vnd.oci.image.index.v1+json";
export const manifestType = "application/vnd.oci.image.manifest.v1+json";
export const provenance = "https://slsa.dev/provenance/v1";
export const spdx = "https://spdx.dev/Document";
export const digestPattern = /^sha256:[0-9a-f]{64}$/;
export function distributionIndex(manifests) {
  return JSON.stringify({ schemaVersion: 2, mediaType: indexType, manifests });
}
export function descriptor(entry) {
  const { mediaType, digest, size, platform, annotations } = entry;
  assert.equal(mediaType, manifestType);
  assert.match(digest, digestPattern);
  assert(Number.isSafeInteger(size) && size > 0);
  const known = ["vnd.docker.reference.digest", "vnd.docker.reference.type"];
  const verified = Object.fromEntries(
    known.filter((k) => annotations?.[k]).map((k) => [k, annotations[k]]),
  );
  return {
    mediaType,
    digest,
    size,
    platform,
    ...(Object.keys(verified).length ? { annotations: verified } : {}),
  };
}

export function verifyChild(version, sourceCommit, child) {
  assert.match(sourceCommit, /^[a-f0-9]{40}$/);
  assert(["amd64", "arm64"].includes(child.platform));
  const [image, ...proofs] = child.manifests;
  assert.deepEqual(child.manifests.map(descriptor), child.manifests);
  assert.equal(
    child.indexDigest,
    "sha256:" + hex(distributionIndex(child.manifests)),
  );
  assert.equal(image.platform.os, "linux");
  assert.equal(image.platform.architecture, child.platform);
  assert.equal(image.digest, child.childDigest);
  assert.match(child.configDigest, digestPattern);
  assert(proofs.length >= 1);
  assert.deepEqual(child.predicates, [provenance, spdx]);
  for (const proof of proofs) {
    assert.deepEqual(proof.platform, {
      os: "unknown",
      architecture: "unknown",
    });
    assert.equal(
      proof.annotations["vnd.docker.reference.type"],
      "attestation-manifest",
    );
    assert.equal(
      proof.annotations["vnd.docker.reference.digest"],
      image.digest,
    );
  }
  assert.equal(child.sourceCommit, sourceCommit);
  assert.equal(
    child.architecture,
    child.platform === "amd64" ? "x64" : "arm64",
  );
  for (const value of [
    child.sourceTreeHash,
    child.actionManifestSha256,
    child.buildManifestSha256,
  ]) {
    assert.match(value, /^[a-f0-9]{64}$/);
  }
  assert.match(child.buildNonce, /^[a-f0-9]{32}$/);
  assert.equal(
    child.artifactId,
    hex(
      [
        sourceCommit,
        child.sourceTreeHash,
        child.architecture,
        child.buildNonce,
      ].join(":"),
    ),
  );
  assert.equal(child.deploymentId, child.artifactId.slice(0, 32));
  assert.equal(child.version, version + "+" + child.artifactId.slice(0, 12));
}

export function verifyRecord(version, record, index) {
  const { children, sourceCommit, indexDigest } = record;
  assert.deepEqual(
    children.map((c) => c.platform),
    ["amd64", "arm64"],
  );
  const manifests = children.flatMap((c) => c.manifests);
  assert.equal(new Set(manifests.map((m) => m.digest)).size, manifests.length);
  assert.equal(JSON.stringify(index), distributionIndex(manifests));
  assert.equal("sha256:" + hex(distributionIndex(manifests)), indexDigest);
  for (const child of children) verifyChild(version, sourceCommit, child);
  const [amd, arm] = children;
  assert.equal(amd.sourceTreeHash, arm.sourceTreeHash);
  for (const key of [
    "childDigest",
    "configDigest",
    "buildNonce",
    "artifactId",
    "deploymentId",
    "actionManifestSha256",
  ]) {
    assert.notEqual(amd[key], arm[key], key);
  }
  return indexDigest;
}

if (import.meta.main) {
  const [version, record, index] = process.argv.slice(2);
  const raw = readFileSync(index);
  const digest = verifyRecord(
    version,
    JSON.parse(readFileSync(record)),
    JSON.parse(raw),
  );
  assert.equal("sha256:" + hex(raw), digest);
}
