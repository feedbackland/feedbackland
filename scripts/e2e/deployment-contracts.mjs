import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { load, loadAll } from "js-yaml";
import { renderDeployment } from "../render-kubernetes.mjs";

const read = (path) => readFileSync(path, "utf8");
const index = {
  schemaVersion: 2,
  manifests: ["amd64", "arm64", "unknown"].map((architecture, i) => ({
    mediaType: "application/vnd.oci.image.manifest.v1+json",
    platform: { os: i === 2 ? "unknown" : "linux", architecture },
    digest: "sha256:" + String(i + 1).repeat(64),
  })),
};
for (const [i, arch] of ["amd64", "arm64"].entries()) {
  const rendered = renderDeployment(index, arch);
  const [deployment, service] = loadAll(rendered);
  assert.deepEqual(deployment.spec.strategy, { type: "Recreate" });
  assert.deepEqual(
    service.spec.selector,
    deployment.spec.template.metadata.labels,
  );
  const pod = deployment.spec.template.spec;
  assert.equal(pod.nodeSelector["kubernetes.io/arch"], arch);
  assert.equal(pod.nodeSelector["kubernetes.io/os"], "linux");
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(pod.securityContext.runAsNonRoot, true);
  assert.equal(pod.containers.length, 1);
  const [app] = pod.containers;
  assert.equal(
    app.image,
    "ghcr.io/feedbackland/feedbackland@" + index.manifests[i].digest,
  );
  assert.equal(app.securityContext.readOnlyRootFilesystem, true);
  assert.equal(app.securityContext.allowPrivilegeEscalation, false);
  assert.deepEqual(app.securityContext.capabilities.drop, ["ALL"]);
  assert.deepEqual(app.volumeMounts.map((v) => v.mountPath).sort(), [
    "/app/.next/cache",
    "/tmp",
  ]);
  for (const mount of app.volumeMounts)
    assert.deepEqual(pod.volumes.find((v) => v.name === mount.name).emptyDir, {
      medium: "Memory",
      sizeLimit: "64Mi",
    });
  assert.equal(app.readinessProbe.httpGet.path, "/api/health");
  assert.equal(app.livenessProbe.tcpSocket.port, "http");
  assert(
    app.startupProbe.failureThreshold * app.startupProbe.periodSeconds >= 1020,
  );
  assert.deepEqual(
    app.env.find((v) => v.name === "DATABASE_URL").valueFrom.secretKeyRef,
    { name: "feedbackland-config", key: "DATABASE_URL" },
  );
  if (process.argv[2])
    writeFileSync(join(process.argv[2], arch + ".yaml"), rendered, {
      flag: "wx",
    });
}
const [valid] = index.manifests;
for (const manifests of [
  [],
  [valid, valid],
  [{ ...valid, digest: "latest" }],
  [{ ...valid, platform: { ...valid.platform, os: "windows" } }],
]) {
  assert.throws(() => renderDeployment({ ...index, manifests }, "amd64"));
}
assert.throws(() => renderDeployment(index, "unknown"));
const repo = "ghcr.io/feedbackland/feedbackland:";
const stable = load(read("render.yaml"));
const candidate = load(read("deploy/render-rc.yaml"));
assert.equal(stable.services.length, 1);
assert.equal(stable.databases.length, 1);
const [web] = stable.services,
  [db] = stable.databases;
assert.equal(web.image.url, repo + "1");
const version = JSON.parse(read("package.json")).version;
const candidateImage = candidate.services[0].image.url;
assert(candidateImage.startsWith(repo));
assert.match(candidateImage.slice(repo.length), /^1\.0\.0-rc\.[1-9]\d*$/);
if (version.includes("-rc.")) assert.equal(candidateImage, repo + version);
candidate.services[0].image.url = web.image.url;
assert.deepEqual(candidate, stable);
assert.equal(web.runtime, "image");
assert.equal(web.autoDeployTrigger, "off");
assert.equal(web.healthCheckPath, "/api/health");
assert.equal(db.postgresMajorVersion, "18");
assert.deepEqual(db.ipAllowList, []);
assert.equal(db.diskSizeGB, 1);
assert.equal(web.region, db.region);
assert.equal(web.plan, "0.5c-512mb");
assert.equal(db.plan, "0.1c-256mb");
assert.deepEqual(web.envVars, [
  {
    key: "DATABASE_URL",
    fromDatabase: { name: db.name, property: "connectionString" },
  },
  { key: "BETTER_AUTH_SECRET", generateValue: true },
  { key: "SETUP_CODE", generateValue: true },
  { key: "CLIENT_IP_HEADER", value: "true-client-ip" },
  { key: "MAX_IMAGE_STORAGE_BYTES", value: "600000000" },
]);
const railway = read("deploy/railway/TEMPLATE.md");
for (const line of [
  'SETUP_CODE=${{secret(64, "abcdef0123456789")}}',
  'BETTER_AUTH_SECRET=${{secret(64, "abcdef0123456789")}}',
  'POSTGRES_PASSWORD=${{secret(32, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")}}',
  "DATABASE_URL=postgres://postgres:${{postgres.POSTGRES_PASSWORD}}@${{postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/feedbackland",
  "APP_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}",
  "CLIENT_IP_HEADER=x-real-ip",
  "/var/lib/postgresql",
  "/api/health",
  "pgvector/pgvector:pg18",
  candidateImage,
])
  assert(railway.includes(line));
console.log(
  "Deployment templates passed for both Linux architectures, Render and Railway.",
);
