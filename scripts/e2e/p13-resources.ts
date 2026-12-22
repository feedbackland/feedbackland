import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { command, eventually } from "./run";

// Docker reports the containers in arbitrary order. Sum simultaneous readings,
// since summing separate peaks would overstate what the two services used.
async function reading(app: string, db: string) {
  const output = await command(
    "docker",
    [
      "stats",
      "--no-stream",
      "--no-trunc",
      "--format",
      "{{.ID}} {{.MemUsage}}",
      app,
      db,
    ],
    { timeout: 20000 },
  );
  const memory = new Map<string, number>();
  for (const line of output.split(/\r?\n/)) {
    const row = line.match(/^([a-f0-9]{12,64})\s+([0-9.]+)([KMGT]?i?B)\s*\//);
    assert(row, "Docker did not return per-container memory usage");
    const [, id, quantity, unit] = row;
    const power = ["B", "KiB", "MiB", "GiB", "TiB"].indexOf(unit);
    assert(
      power >= 0 && Number(quantity) > 0,
      "Docker cgroup memory statistics are required",
    );
    const matches = [app, db].filter(
      (ref) =>
        /^[a-f0-9]{12,64}$/.test(ref) &&
        (id.startsWith(ref) || ref.startsWith(id)),
    );
    assert.equal(matches.length, 1, "Ambiguous container statistics");
    assert(!memory.has(matches[0]), "Duplicate container statistics");
    memory.set(matches[0], Math.round(Number(quantity) * 1024 ** power));
  }
  const appBytes = memory.get(app),
    databaseBytes = memory.get(db);
  assert(appBytes && databaseBytes && app !== db);
  return { appBytes, databaseBytes, combinedBytes: appBytes + databaseBytes };
}

export async function profileBackfill<T>(
  app: string,
  db: string,
  sql: (statement: string) => Promise<string>,
  journey: () => Promise<T>,
) {
  const driver = await command("docker", [
    "info",
    "--format",
    "{{.CgroupDriver}}",
  ]);
  // With the "none" driver Docker can return the host's whole memory
  // usage for each container. Adding those readings is meaningless.
  assert(
    ["systemd", "cgroupfs"].includes(driver),
    "Use a Docker host with separate container cgroups for the resource check",
  );
  const marker = "P13" + randomBytes(12).toString("hex");
  const owned = `"plainText" = '${marker}'`;
  const count = async () =>
    Number(await sql(`select count(embedding) from feedback where ${owned}`));
  await sql(`insert into feedback(title,description,"plainText","moderationState")
    select 'Deployment workload '||i,'${marker}','${marker}','screened'
    from generate_series(1,1000) i`);
  try {
    assert.equal(
      await sql("select count(*) from feedback where " + owned),
      "1000",
    );
    // The width probe replaces the first app. Allow its 90-second maintenance
    // lease to expire before the next owner starts indexing this cohort.
    const before = await eventually(
      count,
      (n) => n > 0 && n < 1000,
      135000,
      1000,
    );
    let active = true;
    const samples: Awaited<ReturnType<typeof reading>>[] = [];
    const measuring = (async () => {
      do {
        samples.push(await reading(app, db));
      } while (active);
    })();
    // Observe rejection immediately, but always join the sampler and propagate
    // its result before removing any rows or tearing down the containers.
    void measuring.catch(() => {});
    let result: T;
    try {
      result = await journey();
      await eventually(count, (n) => n > before, 30000);
    } finally {
      active = false;
      await measuring;
    }
    const after = await count();
    const peak = samples.reduce((best, row) =>
      row.combinedBytes > best.combinedBytes ? row : best,
    );
    const resources = {
      driver,
      posts: 1000,
      indexedBefore: before,
      indexedAfter: after,
      samples: samples.length,
      peak,
    };
    return { result, resources };
  } finally {
    await sql("delete from feedback where " + owned);
    assert.equal(
      await sql("select count(*) from feedback where " + owned),
      "0",
    );
  }
}
