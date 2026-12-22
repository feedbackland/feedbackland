// Manual P13 exercise on an exact, unpublished native build. No project
// inputs or file parameters. Only the two synthetic boards can be copied.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { command, eventually, toolEnvironment } from "../scripts/e2e/run";
import { submitSetup } from "../scripts/e2e/setup-browser";
import { verifyBackupUpgrade } from "../scripts/e2e/p13-backups";
import { phaseFour } from "../scripts/e2e/v4-social";
import {
  connection,
  remoteCopy,
  temporaryProject,
  type Point,
} from "./p13-neon";

let stage = "verify opt-in and image";
const docker = (...args: string[]) => command("docker", args);

async function board(image: string, database: string) {
  stage = "Neon TLS";
  const tls = await connection(database, async (db, protocol) => {
    const { rows } = await db.query(
      "select current_setting('server_version_num')::integer as version, to_regclass('public.settings') is null as fresh",
    );
    assert(rows[0].fresh && Number.isSafeInteger(rows[0].version));
    return {
      postgres: rows[0].version,
      protocol,
      sslmode: "verify-full",
      hostnameVerified: true,
    };
  });
  console.log("P13_NEON_TLS=" + JSON.stringify(tls));
  const setup = randomBytes(32).toString("hex");
  const browser = await chromium.launch({ env: toolEnvironment() });
  const description = "Neon restart " + randomUUID();
  let post: string | undefined;
  try {
    for (const mode of ["initialize", "restart"]) {
      stage = "Neon " + mode;
      const name = "p13-neon-" + randomUUID();
      const id = await command(
        "docker",
        [
          "run",
          "--pull",
          "never",
          "--name",
          name,
          "-d",
          "--log-driver=none",
          "-p",
          "127.0.0.1::3000",
          "-e",
          "DATABASE_URL",
          ...(mode === "initialize" ? ["-e", "SETUP_CODE"] : []),
          image,
        ],
        { env: { DATABASE_URL: database, SETUP_CODE: setup } },
      );
      assert.match(id, /^[0-9a-f]{64}$/);
      try {
        const port = await docker("port", id, "3000/tcp");
        assert(/^127\.0\.0\.1:\d+$/.test(port));
        const base = "http://" + port;
        await eventually(
          () =>
            fetch(base + "/api/health", {
              signal: AbortSignal.timeout(5000),
            }).then((r) => r.status),
          (status) => status === 200,
          105_000,
          1000,
        );
        const identity = JSON.parse(
          await docker("exec", id, "cat", "/app/build-identity.json"),
        );
        assert(identity.sourceCommit === process.env.SOURCE_COMMIT);
        const page = await browser.newPage();
        try {
          if (mode === "initialize") {
            stage = "Neon setup and write";
            await submitSetup(page, base, setup);
            const response = await page.request.post(
              base + "/api/feedback/create",
              { data: { description } },
            );
            assert.equal(response.status(), 201);
            post = (await response.json()).id;
            assert(typeof post === "string" && /^[a-f0-9-]{36}$/.test(post));
          } else {
            stage = "Neon fresh anonymous read";
            await page.goto(base);
            const card = page.locator('[data-post-id="' + post + '"]');
            await card.waitFor({ state: "visible" });
            assert((await card.innerText()).includes(description));
          }
        } finally {
          await page.close();
        }
      } finally {
        await docker("rm", "-f", "-v", id);
      }
    }
  } finally {
    await browser.close();
  }
  stage = "verify durable post and pgvector";
  const vector = await connection(database, async (db) => {
    const { rows } = await db.query(
      'select "plainText" from feedback where id=$1',
      [post],
    );
    assert(rows.length === 1 && rows[0].plainText === description);
    const result = await db.query(
      "select extversion from pg_extension where extname='vector' and exists (select from kysely_migration where name='0001_init')",
    );
    const value = result.rows[0].extversion;
    assert(typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value));
    return value;
  });
  return {
    ...tls,
    vector,
    setup: true,
    anonymousAfterRestart: true,
    sqlPostMatched: true,
  };
}

async function drill(database: string, image: string) {
  stage = "initialize off-host storage";
  await connection(database, async (db) => {
    await db.query("create schema drill");
    await db.query("revoke all on schema drill from public");
    await db.query(
      "create table drill.points(id uuid primary key, body bytea not null)",
    );
  });
  const points: Point[] = [];
  const copy = remoteCopy(database, (point) => points.push(point));
  function finish(index: number) {
    assert.equal(points.length, index + 1);
    const point = points[index];
    const elapsedMs = Date.now() - Date.parse(point.incident);
    assert(elapsedMs > 0 && elapsedMs <= 7_200_000);
    return { ...point, elapsedMs };
  }
  stage = "scheduled off-host backup and major upgrade";
  const upgrade = await verifyBackupUpgrade(image, copy);
  assert(
    upgrade.exactSearch &&
      upgrade.passwordLogin &&
      upgrade.attachmentHashMatched,
  );
  const scheduled = finish(0);
  console.log("P13_SCHEDULED=" + JSON.stringify(scheduled));
  stage = "controlled integration restore";
  const dir = await mkdtemp(join(tmpdir(), "p13-private-"));
  const checks: string[] = [];
  try {
    await phaseFour(
      image,
      "p07-" + Date.now() + "-" + randomBytes(4).toString("hex"),
      dir,
      async (name, action) => {
        const previous = stage;
        stage = name;
        const evidence = await action();
        if (name === "social/mail-reset-links") {
          const mail = evidence as {
            delivered: number;
            emailReset: boolean;
            singleUse: boolean;
          };
          assert(mail.delivered === 1 && mail.emailReset && mail.singleUse);
        }
        checks.push(name);
        console.log("Verified " + name);
        // A successful finally handler must not hide a prior failed step.
        if (name === "social/cleanup") stage = previous;
      },
      true,
      copy,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  const integrations = finish(1);
  const restored = checks.indexOf("social/encrypted-integration-restore");
  assert(restored >= 0);
  for (const step of [
    "mail-reset-links",
    "browser-chromium",
    "browser-firefox",
    "browser-webkit",
  ])
    assert(checks.indexOf("social/" + step) > restored);
  stage = "verify retained points";
  await connection(database, async (db) => {
    const { rows } = await db.query(
      "select encode(sha256(body),'hex') as digest from drill.points",
    );
    assert(
      rows.length === 2 &&
        points.every((point) => rows.some((r) => r.digest === point.sha256)),
    );
  });
  return { scheduled, integrations, checks };
}

async function main() {
  assert(process.argv.length === 3 && process.argv[2] === "--temporary-neon");
  assert(process.env.GITHUB_ACTIONS === "true" && !process.env.DATABASE_URL);
  const native = JSON.parse(await readFile("amd64.json", "utf8"));
  const controller = JSON.parse(
    await readFile("lib/build-identity.json", "utf8"),
  );
  assert.equal(controller.sourceCommit, native.sourceCommit);
  assert.equal(controller.sourceTreeHash, native.sourceTreeHash);
  const image = await docker(
    "image",
    "inspect",
    "--format",
    "{{.Id}}",
    "feedbackland:ci",
  );
  assert(image === native.configDigest && /^sha256:[a-f0-9]{64}$/.test(image));
  assert(native.sourceCommit === process.env.SOURCE_COMMIT);
  stage = "provision temporary Neon";
  let result;
  await temporaryProject(async (database) => {
    const neon = await board(image, database);
    console.log("P13_NEON=" + JSON.stringify(neon));
    const recovery = await drill(database, image);
    result = { image, sourceCommit: native.sourceCommit, neon, ...recovery };
    stage = "delete temporary project";
  });
  assert(result);
  console.log("Deleted the temporary Neon project");
  console.log("P13_OPERATOR=" + JSON.stringify(result));
}

void main().catch((error: unknown) => {
  // Retain a diagnostic location without URLs, command output or credentials.
  const source =
    error instanceof Error
      ? error.stack
          ?.match(
            /(?:p13-[a-z-]+|v4-social|setup-browser|p05-contracts|social-recovery-browser)\.ts:\d+:\d+/g,
          )
          ?.slice(0, 5)
          .join(" ")
      : undefined;
  console.error("P13 drill failed during", stage, source || "");
  process.exitCode = 1;
});
