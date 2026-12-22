// Read the actual local OCI output. No registry login or publication is needed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { blob, inspectChild } from "./release-layout.mjs";
import {
  descriptor,
  distributionIndex,
  hex,
  indexType,
  verifyRecord,
} from "./check-release-record.mjs";
import { childReference } from "../scripts/render-kubernetes.mjs";

const [mode, dir, arch] = process.argv.slice(2);
const commit = process.env.SOURCE_COMMIT;
assert.match(commit, /^[0-9a-f]{40}$/);
const version = JSON.parse(readFileSync("package.json")).version;
const file = (name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const json = (entry) => JSON.parse(blob(dir, entry).bytes);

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
  const manifests = [
    descriptor(runnable),
    ...index.manifests
      .filter(
        (entry) =>
          entry.annotations?.["vnd.docker.reference.digest"] === digest &&
          entry.platform?.os === "unknown",
      )
      .map(descriptor),
  ];
  assert.equal(
    manifests.length,
    index.manifests.length,
    "Unexpected native descriptors",
  );
  const row = inspectChild(dir, version, commit, arch, manifests);
  // Give Docker the inspected child, not a second compilation of its source.
  // The docker-archive manifest references the exact verified OCI blobs.
  if (arch === "amd64") {
    const child = json(runnable);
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
  const { indexDigest } = row;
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
  return row;
}

if (mode === "inspect") {
  const row = inspect();
  writeFileSync(arch + ".json", JSON.stringify(row, null, 2) + "\n", {
    flag: "wx",
  });
  console.log("P13_NATIVE=" + JSON.stringify(row));
} else {
  assert.equal(mode, "compare");
  const children = ["amd64", "arm64"].map((platform) =>
    file(platform + ".json"),
  );
  const index = distributionIndex(children.flatMap((row) => row.manifests));
  const indexDigest = "sha256:" + hex(index);
  const record = { sourceCommit: commit, indexDigest, children };
  verifyRecord(version, record, JSON.parse(index));
  writeFileSync(join(dir, "index.json"), index, { flag: "wx" });
  writeFileSync(
    join(dir, "release-record.json"),
    JSON.stringify(record, null, 2) + "\n",
    { flag: "wx" },
  );
  console.log("P13_INDEX=" + indexDigest);
  console.log(
    "Verified native child digests and independent build identities on " +
      commit,
  );
}
