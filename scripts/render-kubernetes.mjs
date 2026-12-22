import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = "ghcr.io/feedbackland/feedbackland";
const digest = /^sha256:[a-f0-9]{64}$/;

// The caller supplies a trusted, signed release index. Ignore provenance and
// SBOM descriptors, which are not runnable children.
export function childReference(index, arch) {
  assert(["amd64", "arm64"].includes(arch), "Expected amd64 or arm64");
  assert.equal(index.schemaVersion, 2);
  const children = index.manifests.filter(
    ({ platform }) =>
      platform?.os === "linux" && platform.architecture === arch,
  );
  assert.equal(children.length, 1, "Expected exactly one matching Linux child");
  const [child] = children;
  assert(
    [
      "application/vnd.oci.image.manifest.v1+json",
      "application/vnd.docker.distribution.manifest.v2+json",
    ].includes(child.mediaType),
  );
  assert.match(child.digest, digest);
  return repo + "@" + child.digest;
}

export function renderDeployment(index, arch) {
  const template = readFileSync(
    new URL("../deploy/kubernetes.yaml", import.meta.url),
    "utf8",
  );
  const ref = childReference(index, arch);
  assert.equal(template.split(repo + "@RELEASE_CHILD_DIGEST").length, 2);
  assert.equal(template.split("kubernetes.io/arch: amd64").length, 2);
  return template
    .replace(repo + "@RELEASE_CHILD_DIGEST", ref)
    .replace("kubernetes.io/arch: amd64", "kubernetes.io/arch: " + arch);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [id, arch = "amd64", ...extra] = process.argv.slice(2);
  assert(
    digest.test(id) && !extra.length && ["amd64", "arm64"].includes(arch),
    "Usage: node scripts/render-kubernetes.mjs sha256:<signed-index-digest> [amd64|arm64]",
  );
  const raw = execFileSync(
    "docker",
    ["buildx", "imagetools", "inspect", "--raw", repo + "@" + id],
    { encoding: "utf8", timeout: 60000 },
  );
  process.stdout.write(renderDeployment(JSON.parse(raw), arch));
}
