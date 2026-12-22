import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const hex = (data) => createHash("sha256").update(data).digest("hex");
export function verifyRecord(version, record, index) {
  const { children, sourceCommit, indexDigest } = record;
  assert.match(sourceCommit, /^[a-f0-9]{40}$/);
  assert.deepEqual(
    children.map((c) => c.platform),
    ["amd64", "arm64"],
  );
  assert.equal(index.schemaVersion, 2);
  assert.equal(index.mediaType, "application/vnd.oci.image.index.v1+json");
  assert.equal("sha256:" + hex(JSON.stringify(index)), indexDigest);
  assert.deepEqual(
    index.manifests,
    children.flatMap((c) => c.manifests),
  );
  assert.equal(children[0].sourceTreeHash, children[1].sourceTreeHash);
  for (const child of children) {
    const [image, ...proofs] = child.manifests;
    assert.equal(image.platform.os, "linux");
    assert.equal(image.platform.architecture, child.platform);
    assert.equal(image.digest, child.childDigest);
    for (const digest of [child.childDigest, child.configDigest])
      assert.match(digest, /^sha256:[0-9a-f]{64}$/);
    assert(proofs.length >= 1);
    assert(
      Array.isArray(child.predicates) &&
        child.predicates.every((value) => typeof value === "string"),
    );
    const predicates = new Set(child.predicates);
    assert(
      predicates.has("https://spdx.dev/Document"),
      "Missing SPDX document",
    );
    assert(
      predicates.has("https://slsa.dev/provenance/v1"),
      "Missing SLSA v1 provenance",
    );
    for (const proof of proofs) {
      assert.equal(proof.platform.os, "unknown");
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
    assert.match(child.sourceTreeHash, /^[a-f0-9]{64}$/);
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
    assert.equal(child.version, version + "+" + child.artifactId.slice(0, 12));
  }
  return indexDigest;
}
if (import.meta.main) {
  const [version, record, index] = process.argv.slice(2);
  const json = (file) => JSON.parse(readFileSync(file, "utf8"));
  verifyRecord(version, json(record), json(index));
}
