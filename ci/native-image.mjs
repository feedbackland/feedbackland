// Read the actual local OCI output. No registry login or publication is needed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { verifyRecord } from "./check-release-record.mjs";
import { childReference } from "../scripts/render-kubernetes.mjs";

const [mode, dir, arch] = process.argv.slice(2);
const commit = process.env.SOURCE_COMMIT;
assert.match(commit, /^[0-9a-f]{40}$/);
const hex = (data) => createHash("sha256").update(data).digest("hex");
const file = (name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
function blob(descriptor) {
  assert.match(descriptor.digest, /^sha256:[0-9a-f]{64}$/);
  const path = join(dir, "blobs", "sha256", descriptor.digest.slice(7));
  const data = readFileSync(path);
  assert.equal(hex(data), descriptor.digest.slice(7));
  assert.equal(data.length, descriptor.size);
  return { path, data };
}
const json = (descriptor) => JSON.parse(blob(descriptor).data.toString("utf8"));
function verifyIdentity(row, platform) {
  const {
    sourceCommit,
    sourceTreeHash,
    architecture,
    buildNonce,
    artifactId,
    deploymentId,
    version,
  } = row;
  assert.equal(sourceCommit, commit);
  assert.equal(architecture, platform === "amd64" ? "x64" : "arm64");
  assert.match(sourceTreeHash, /^[a-f0-9]{64}$/);
  assert.match(buildNonce, /^[a-f0-9]{32}$/);
  assert.equal(
    artifactId,
    hex([commit, sourceTreeHash, architecture, buildNonce].join(":")),
  );
  assert.equal(deploymentId, artifactId.slice(0, 32));
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(version, pkg.version + "+" + artifactId.slice(0, 12));
  return {
    sourceCommit,
    sourceTreeHash,
    architecture,
    buildNonce,
    artifactId,
    deploymentId,
    version,
  };
}

const indexType = "application/vnd.oci.image.index.v1+json";
function distributionIndex(manifests) {
  return JSON.stringify({ schemaVersion: 2, mediaType: indexType, manifests });
}
function descriptor(entry) {
  const { mediaType, digest, size, platform, annotations } = entry;
  assert.equal(mediaType, "application/vnd.oci.image.manifest.v1+json");
  assert.match(digest, /^sha256:[a-f0-9]{64}$/);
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

function inspect() {
  assert(["amd64", "arm64"].includes(arch));
  assert.equal(process.arch, arch === "amd64" ? "x64" : "arm64");
  assert.equal(
    execFileSync("uname", ["-m"], { encoding: "utf8" }).trim(),
    arch === "amd64" ? "x86_64" : "aarch64",
  );
  let index = file("index.json");
  if (
    index.manifests.length === 1 &&
    index.manifests[0].mediaType.endsWith("index.v1+json")
  ) {
    index = json(index.manifests[0]);
  }
  const digest = childReference(index, arch).split("@")[1];
  const runnable = index.manifests.find((row) => row.digest === digest);
  const child = json(runnable);
  const config = json(child.config);
  assert.equal(config.os, "linux");
  assert.equal(config.architecture, arch);
  assert.equal(config.config.User, "node");
  const manifests = [descriptor(runnable)];
  const predicates = new Set();
  for (const entry of index.manifests) {
    if (
      entry.annotations?.["vnd.docker.reference.digest"] !== digest ||
      entry.platform?.os !== "unknown"
    )
      continue;
    assert.equal(
      entry.annotations["vnd.docker.reference.type"],
      "attestation-manifest",
    );
    manifests.push(descriptor(entry));
    const attestation = json(entry);
    for (const layer of attestation.layers) {
      if (layer.mediaType !== "application/vnd.in-toto+json") continue;
      const statement = json(layer);
      assert(
        statement.subject.some((s) => s.digest.sha256 === digest.slice(7)),
        "Attestation must name the exact Linux child: " +
          statement.predicateType,
      );
      predicates.add(statement.predicateType);
    }
  }
  assert(
    [...predicates].some((t) => t.startsWith("https://slsa.dev/provenance/")),
    "Missing provenance",
  );
  assert(predicates.has("https://spdx.dev/Document"), "Missing SBOM");

  const paths = [
    "build-identity.json",
    ".next/BUILD_ID",
    ".next/required-server-files.json",
    ".next/server/server-reference-manifest.json",
    ".next/build-manifest.json",
  ];
  const files = new Map();
  for (const layer of child.layers) {
    const { path } = blob(layer);
    const entries = execFileSync("tar", ["-tf", path], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    }).split("\n");
    for (const name of paths) {
      const entry = entries.find(
        (s) => s.replace(/^\.\//, "") === "app/" + name,
      );
      if (entry)
        files.set(
          name,
          execFileSync("tar", ["-xOf", path, entry], {
            maxBuffer: 16 * 1024 * 1024,
          }),
        );
    }
  }
  assert.equal(files.size, paths.length, "Incomplete standalone build");
  const identity = verifyIdentity(JSON.parse(files.get(paths[0])), arch);
  assert.equal(files.get(paths[1]).toString().trim(), identity.artifactId);
  assert.equal(
    JSON.parse(files.get(paths[2])).config.deploymentId,
    identity.deploymentId,
  );
  // Give Docker the inspected child, not a second compilation of its source.
  // The docker-archive manifest references the exact verified OCI blobs.
  if (arch === "amd64") {
    const path = (descriptor) => "blobs/sha256/" + descriptor.digest.slice(7);
    const manifest = {
      Config: path(child.config),
      RepoTags: ["feedbackland:ci"],
      Layers: child.layers.map(path),
    };
    writeFileSync(join(dir, "manifest.json"), JSON.stringify([manifest]));
    execFileSync(
      "tar",
      [
        "-cf",
        "child.tar",
        "manifest.json",
        manifest.Config,
        ...new Set(manifest.Layers),
      ],
      { cwd: dir },
    );
  }
  // Build a named local OCI layout containing only the selected runtime
  // and its own attestations. Never re-encode a child manifest or layer.
  const bytes = distributionIndex(manifests);
  const indexDigest = "sha256:" + hex(bytes);
  writeFileSync(join(dir, "blobs", "sha256", indexDigest.slice(7)), bytes);
  writeFileSync(
    join(dir, "index.json"),
    distributionIndex([
      {
        mediaType: indexType,
        digest: indexDigest,
        size: Buffer.byteLength(bytes),
        annotations: { "org.opencontainers.image.ref.name": "verified" },
      },
    ]),
  );
  return {
    platform: arch,
    indexDigest,
    manifests,
    childDigest: digest,
    configDigest: child.config.digest,
    ...identity,
    actionManifestSha256: hex(files.get(paths[3])),
    buildManifestSha256: hex(files.get(paths[4])),
    predicates: [...predicates].sort(),
  };
}

if (mode === "inspect") {
  const row = inspect();
  writeFileSync(arch + ".json", JSON.stringify(row, null, 2) + "\n", {
    flag: "wx",
  });
  console.log("P13_NATIVE=" + JSON.stringify(row));
} else {
  assert.equal(mode, "compare");
  const [amd, arm] = ["amd64", "arm64"].map((platform) => {
    const row = file(platform + ".json");
    assert.equal(row.platform, platform);
    verifyIdentity(row, platform);
    const manifests = row.manifests.map(descriptor);
    assert.deepEqual(manifests, row.manifests);
    assert.equal(
      row.indexDigest,
      "sha256:" + hex(distributionIndex(manifests)),
    );
    assert.equal(
      childReference({ schemaVersion: 2, manifests }, platform).split("@")[1],
      row.childDigest,
    );
    assert(manifests.length >= 2);
    for (const attestation of manifests.slice(1)) {
      assert.equal(attestation.platform.os, "unknown");
      assert.equal(
        attestation.annotations["vnd.docker.reference.digest"],
        row.childDigest,
      );
    }
    assert.match(row.childDigest, /^sha256:[a-f0-9]{64}$/);
    return row;
  });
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
  const index = distributionIndex([...amd.manifests, ...arm.manifests]);
  const indexDigest = "sha256:" + hex(index);
  writeFileSync(join(dir, "index.json"), index, { flag: "wx" });
  writeFileSync(
    join(dir, "release-record.json"),
    JSON.stringify(
      {
        sourceCommit: commit,
        indexDigest,
        children: [amd, arm],
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  verifyRecord(
    JSON.parse(readFileSync("package.json", "utf8")).version,
    file("release-record.json"),
    file("index.json"),
  );
  console.log("P13_INDEX=" + indexDigest);
  console.log(
    "Verified native child digests and independent build identities on " +
      commit,
  );
}
