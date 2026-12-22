// Optional operator-side observation during an authorized target walk.
// This samples public status. It never deploys, follows redirects or signs in.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { get } from "node:https";
import { setTimeout as sleep } from "node:timers/promises";
import { distributionIndex, verifyRecord } from "./check-release-record.mjs";

export function settingsEndpoint(input) {
  const url = new URL(input);
  assert.equal(url.protocol, "https:");
  assert([url.origin, url.origin + "/"].includes(input));
  return new URL("/api/settings", url.origin);
}

export function targetBuild(version, platform, read = readFileSync) {
  assert.match(version, /^1\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-rc\.[1-9]\d*)?$/);
  assert(["amd64", "arm64"].includes(platform));
  const record = JSON.parse(
    read("deploy/releases/" + version + ".json", "utf8"),
  );
  const manifests = record.children.flatMap((c) => c.manifests);
  const index = verifyRecord(
    version,
    record,
    JSON.parse(distributionIndex(manifests)),
  );
  const child = record.children.find((c) => c.platform === platform);
  return {
    index,
    child: child.childDigest,
    version: child.version,
    identity: child.artifactId + ":" + child.architecture,
  };
}

export async function classify(reply, origin, from, to) {
  if (reply.statusCode !== 200) return "http-" + reply.statusCode;
  if (
    !/^application\/json(?:;|$)/i.test(reply.headers["content-type"] ?? "") ||
    !reply.headers["cache-control"]
      ?.split(",")
      .some((v) => v.trim().toLowerCase() === "no-store")
  )
    return "invalid";
  const chunks = [];
  let size = 0;
  for await (const chunk of reply) {
    size += chunk.length;
    if (size > 65536) return "invalid";
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return "invalid";
  }
  if (body?.appUrl !== origin || body.isSetupComplete !== true)
    return "invalid";
  const matches = (build) =>
    build.version === body.version && build.identity === body.buildIdentity;
  return matches(from) ? "previous" : matches(to) ? "next" : "unknown";
}

export async function sample(url, from, to) {
  let reply;
  try {
    // Each request uses a fresh connection to avoid affinity via a reused socket.
    reply = await new Promise((resolve, reject) => {
      get(
        url,
        {
          agent: false,
          headers: { "Cache-Control": "no-cache" },
          signal: AbortSignal.timeout(4000),
        },
        resolve,
      ).on("error", reject);
    });
    return await classify(reply, url.origin, from, to);
  } catch {
    return "unavailable";
  } finally {
    reply?.destroy();
  }
}

export function outcome(states) {
  const firstNext = states.indexOf("next");
  if (firstNext !== -1 && states.lastIndexOf("previous") > firstNext)
    return "reversion";
  if (states.some((s) => s === "unknown" || s === "invalid"))
    return "unverified response";
  if (states.some((s) => !["previous", "next"].includes(s)))
    return "interrupted";
  if (firstNext < 3 || states.length - firstNext < 3)
    return "insufficient observations";
  return "ordered samples";
}

async function observe() {
  const [origin, platform, before, after, count, ...extra] =
    process.argv.slice(2);
  assert(!extra.length && /^(?:[1-9]\d{1,2}|1[0-7]\d{2}|1800)$/.test(count));
  const url = settingsEndpoint(origin);
  const from = targetBuild(before, platform);
  const to = targetBuild(after, platform);
  assert.notEqual(from.identity, to.identity);
  assert.notEqual(from.index, to.index);
  assert.notEqual(from.child, to.child);
  const samples = [];
  const started = new Date().toISOString();
  const start = performance.now();
  for (let i = 0; i < Number(count); i++) {
    if (i) await sleep(1000);
    const at = performance.now();
    const state = await sample(url, from, to);
    samples.push({
      offsetMs: Math.round(at - start),
      elapsedMs: Math.round(performance.now() - at),
      state,
    });
    if (samples.at(-2)?.state !== state)
      console.error("Observation", i + 1, state);
  }
  const result = outcome(samples.map((s) => s.state));
  console.log(
    JSON.stringify({ started, platform, from, to, samples, result }, null, 2),
  );
  if (result !== "ordered samples") process.exitCode = 1;
}

if (import.meta.main) {
  observe().catch(() => {
    console.error(
      "Expected a board HTTPS origin, amd64 or arm64, two distinct reviewed release versions and a sample count (10 to 1800). Check the records in deploy/releases.",
    );
    process.exitCode = 1;
  });
}
