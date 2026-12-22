import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page, type Response } from "playwright";
import { command, eventually, toolEnvironment } from "./run";
import { submitSetup } from "./setup-browser";
import { waitForDockerNetwork } from "./docker-network";
import { sendImage } from "./image-http-contracts";
import { signIn } from "./v3-auth";
import { sealSecret } from "../../lib/secret-box";
import { recoverBundle, type RecoveryCopy } from "./p13-recovery";

const pg17 =
  "pgvector/pgvector@sha256:5b07d56d9dff59b4dcfa6bb385f1870c9c4a2f30389bab4444e8d361e0739061";
const pg18 =
  "pgvector/pgvector@sha256:2358fcba361ed2233a5ed81b5fe4ca779ccb304120ce531a3bf51c0ed7e2bc11";
const overlay = "deploy/postgres-major-upgrade.yml";
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const dumpName = /^feedbackland-\d{8}T\d{6}Z-[a-zA-Z0-9]{8}\.dump$/;
async function onlyDump(dir: string, previous?: string) {
  const name = await eventually(
    async () => {
      const files = (await readdir(dir)).filter((f) => dumpName.test(f));
      return files.length === 1 ? files[0] : "";
    },
    (name) => !!name && name !== previous,
    30000,
  );
  const path = join(dir, name);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  const bytes = await readFile(path);
  assert.equal(bytes.subarray(0, 5).toString(), "PGDMP");
  return { name, hash: hash(bytes) };
}

// Wait for the restored administrator and the original card before typing.
// A dismissed dialog alone does not establish that the board has switched
// identities. Require the exact search response and its rendered result.
async function restoredSearch(page: Page, token: string, postId: string) {
  const field = page.getByPlaceholder("Search...").first();
  const card = page.locator('[data-post-id="' + postId + '"]');
  const events: string[] = [];
  const methodIndex = (r: Response, method: string) =>
    new URL(r.url()).pathname.split("/").at(-1)!.split(",").indexOf(method);
  const observe = (r: Response) => {
    for (const method of ["issueSearchTicket", "getFeedbackPosts"])
      if (methodIndex(r, method) !== -1)
        events.push(method + "-" + r.request().method() + "-" + r.status());
  };
  page.on("response", observe);
  try {
    await page
      .getByText("Posting as Fixture admin.", { exact: true })
      .waitFor();
    await card.waitFor();
    const [response] = await Promise.all([
      page.waitForResponse((r) => {
        const index = methodIndex(r, "getFeedbackPosts");
        const req = r.request();
        if (index < 0 || req.method() !== "POST") return false;
        const body = req.postDataJSON();
        const sent = body?.[index] ?? body;
        return sent?.json?.searchValue === token && !sent.json.cursor;
      }),
      field.fill(token),
    ]);
    assert.equal(response.status(), 200);
    const batch = await response.json();
    const item = Array.isArray(batch)
      ? batch[methodIndex(response, "getFeedbackPosts")]
      : batch;
    const result = item?.result?.data?.json;
    assert.equal(result?.search?.mode, "exact");
    assert.equal(result.search.status, "ready");
    assert.deepEqual(
      result.feedbackPosts.map((post: { id: string }) => post.id),
      [postId],
    );
    await page
      .getByRole("status")
      .filter({ hasText: "Exact text matches." })
      .first()
      .waitFor();
    await card.filter({ hasText: token }).waitFor();
    assert.equal(await field.inputValue(), token);
  } catch (error) {
    console.error("Restored search diagnostics", {
      events: events.slice(-10),
      queryRetained: await field
        .evaluateAll(
          (elements, needle) =>
            elements.some((n) => (n as HTMLInputElement).value === needle),
          token,
        )
        .catch(() => null),
      alerts: await page
        .getByRole("alert")
        .count()
        .catch(() => null),
      cards: await page
        .locator("[data-post-id]")
        .count()
        .catch(() => null),
    });
    throw error;
  } finally {
    page.off("response", observe);
  }
}

// Real board, two PostgreSQL majors, three clusters. All bind sources are
// private to this run. No host .env, operator credentials or published DB port.
export async function verifyBackupUpgrade(image: string, copy?: RecoveryCopy) {
  const project = "p13-backup-" + randomUUID().slice(0, 12);
  const cwd = await mkdtemp(join(tmpdir(), project + "-"));
  const oldDir = join(cwd, "backups"),
    newDir = join(cwd, "backups-next");
  const setup = randomBytes(32).toString("hex");
  const auth = randomBytes(32).toString("hex");
  const env = {
    FEEDBACKLAND_IMAGE: image,
    BACKUP_INTERVAL_HOURS: "1",
    BACKUP_KEEP: "1",
    BACKUP_UID: String(process.getuid!()),
    BACKUP_GID: String(process.getgid!()),
    POSTGRES_PASSWORD: randomBytes(24).toString("hex"),
    P13_AUTH: auth,
    P13_ROTATED: randomBytes(32).toString("hex"),
    P13_SETUP: setup,
  };
  const docker = (...args: string[]) =>
    command("docker", args, { cwd, env, timeout: 180000 });
  const config =
    (...files: string[]) =>
    (...args: string[]) =>
      docker(
        "compose",
        "-p",
        project,
        "-f",
        "compose.yml",
        ...files.flatMap((f) => ["-f", f]),
        ...args,
      );
  const source = config("source.yml", "test.yml");
  const target = config(overlay, "test.yml", "pinned.yml");
  const sql = (db: string, query: string) =>
    (db === "db" ? source : target)(
      "exec",
      "-T",
      db,
      "psql",
      "-XAtq",
      "-U",
      "postgres",
      "-d",
      "feedbackland",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      query,
    );
  const start = [
    "up",
    "-d",
    "--wait",
    "--wait-timeout",
    "120",
    "--pull",
    "never",
  ];
  const browser = await chromium.launch({ env: toolEnvironment() });
  const appUrl = async (compose: typeof source) => {
    const port = (await compose("port", "app", "3000")).match(
      /127\.0\.0\.1:(\d+)/,
    );
    assert(port);
    return "http://127.0.0.1:" + port[1];
  };
  const token = "restored" + randomBytes(8).toString("hex");
  let initialized = false;
  try {
    await Promise.all(
      [oldDir, newDir, join(cwd, "deploy")].map((dir) =>
        mkdir(dir, { mode: 0o700 }),
      ),
    );
    for (const file of ["compose.yml", overlay])
      await copyFile(file, join(cwd, file));
    await writeFile(
      join(cwd, "source.yml"),
      [
        "services:",
        "  db:",
        "    image: " + pg17,
        "    volumes: !override ['db:/var/lib/postgresql/data']",
        "  backup:",
        "    image: " + pg17,
      ].join("\n"),
    );
    await writeFile(
      join(cwd, "test.yml"),
      [
        "services:",
        "  app:",
        "    ports: !override ['127.0.0.1::3000']",
        "    environment:",
        "      SETUP_CODE: $P13_SETUP",
        "      BETTER_AUTH_SECRET: $P13_AUTH",
        "    healthcheck: {interval: 1s}",
      ].join("\n"),
    );
    const deployed = JSON.parse(
      await config(overlay)(
        "--profile",
        "backup",
        "config",
        "--format",
        "json",
      ),
    ).services;
    assert.deepEqual(Object.keys(deployed).sort(), [
      "app",
      "backup-next",
      "db-next",
    ]);
    for (const s of ["app", "backup-next"])
      assert.deepEqual(Object.keys(deployed[s].depends_on), ["db-next"]);
    assert.equal(deployed["db-next"].ports, undefined);
    assert.equal(deployed["db-next"].image, "pgvector/pgvector:pg18");
    assert.equal(deployed["backup-next"].image, deployed["db-next"].image);
    assert.equal(deployed["backup-next"].environment.PGHOST, "db-next");
    assert.equal(
      new URL(deployed.app.environment.DATABASE_URL).hostname,
      "db-next",
    );
    assert.equal(deployed["db-next"].volumes.length, 1);
    assert.equal(deployed["db-next"].volumes[0].target, "/var/lib/postgresql");
    assert.equal(deployed["db-next"].volumes[0].source, "feedbackland-db-next");
    const plain = JSON.parse(
      await config()("config", "--format", "json"),
    ).services;
    assert.deepEqual(Object.keys(plain).sort(), ["app", "db"]);
    // Only the test override pins the exact toolchain used by this run.
    await writeFile(
      join(cwd, "pinned.yml"),
      [
        "services:",
        "  db-next:",
        "    image: " + pg18,
        "  backup-next:",
        "    image: " + pg18,
        "  proof:",
        "    image: " + pg18,
        "    environment:",
        "      POSTGRES_DB: feedbackland",
        "      POSTGRES_PASSWORD: $POSTGRES_PASSWORD",
        "    healthcheck:",
        "      test: ['CMD','pg_isready','-h','127.0.0.1','-U','postgres']",
        "      interval: 1s",
        "      retries: 60",
        "    tmpfs: ['/var/lib/postgresql']",
      ].join("\n"),
    );
    for (const pg of [pg17, pg18]) {
      try {
        await docker("image", "inspect", "--format", "{{.Id}}", pg);
      } catch {
        await docker("pull", pg);
      }
    }
    initialized = true;
    await source(...start, "app");
    const identity = JSON.parse(
      await source("exec", "-T", "app", "cat", "/app/build-identity.json"),
    );
    const base = await appUrl(source);
    await waitForDockerNetwork();
    const page = await browser.newPage();
    await submitSetup(page, base, setup);
    const uploaded = await sendImage(base);
    assert.equal(uploaded.status, 201);
    const { url } = await uploaded.json();
    assert.match(url, /^\/api\/images\/[0-9a-f-]{36}$/);
    const attachment = hash(
      Buffer.from(await (await fetch(base + url)).arrayBuffer()),
    );
    const post = await fetch(base + "/api/feedback/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        description: "<p>" + token + '</p><img src="' + url + '">',
      }),
    });
    assert.equal(post.status, 201);
    const { id: postId } = await post.json();
    assert.match(postId, /^[0-9a-f-]{36}$/);
    await page.close();
    await source("stop", "app");
    // Keep AI off throughout. Test the actual status path with a sealed,
    // synthetic credential that cannot authorize provider requests.
    const key = "fixture-only-" + randomBytes(20).toString("hex");
    const sealed = sealSecret(key, auth, "ai_settings.apiKey");
    await sql(
      "db",
      `
      update ai_settings set enabled=false, "apiKey"='${sealed}',
        "apiKeyDigest"='${hash(Buffer.from(key))}', "apiKeyLast4"='${key.slice(-4)}', "apiKeySetAt"=now() where id=1;
      insert into auth_verification(id,identifier,value,"expiresAt") values
        ('pending','popup-handoff:pending','fixture',now()+interval '1 hour'),
        ('reset','reset-password:pending','fixture',now()+interval '1 hour');
      insert into admin_invites(email) values ('ops@fixture.invalid');`,
    );
    const snapshot =
      "select json_build_array((select \"platformTitle\" from settings),(select count(*) from \"user\"),(select count(*) from auth_account),(select count(*) from feedback),(select count(*) from image_ref),(select encode(sha256(bytes),'hex') from images),(select extnamespace::regnamespace::text from pg_extension where extname='vector'))";
    const expected = await sql("db", snapshot);
    assert.deepEqual(JSON.parse(expected), [
      "Fixture board",
      1,
      1,
      1,
      1,
      attachment,
      "public",
    ]);
    const sentinel = join(oldDir, "feedbackland-manual.dump");
    await writeFile(sentinel, "untouched");
    await source("up", "-d", "--pull", "never", "backup");
    const first = await onlyDump(oldDir);
    const container = await source("ps", "-q", "backup");
    const script = JSON.parse(
      await docker("inspect", "--format", "{{json .Config.Cmd}}", container),
    )[0];
    let invalid = 0;
    for (const [key, limit] of [
      ["BACKUP_KEEP", 365],
      ["BACKUP_INTERVAL_HOURS", 168],
    ] as const) {
      for (const value of [
        "",
        "0",
        "-1",
        "1.5",
        "bad",
        "01",
        " 1",
        String(limit + 1),
        "999999999999999999999",
      ]) {
        await assert.rejects(
          docker(
            "exec",
            "-e",
            key + "=" + value,
            container,
            "sh",
            "-ec",
            script,
          ),
          new RegExp(key + " must be"),
        );
        invalid++;
      }
    }
    await assert.rejects(
      docker(
        "exec",
        "-e",
        "CUSTOM_DATABASE=yes",
        container,
        "sh",
        "-ec",
        script,
      ),
      /custom DATABASE_URL/,
    );
    await assert.rejects(
      docker("exec", container, "sh", "-ec", script),
      /already in use/,
    );
    assert.deepEqual(await onlyDump(oldDir), first);
    await source("stop", "backup");
    assert.equal(
      await docker("inspect", "--format", "{{.State.ExitCode}}", container),
      "0",
    );
    // Run the same command with exactly one failing executable and a short
    // sleep stub. Assert one full scheduled delay, no retries and no rotation.
    for (const fail of ["pg_dump", "pg_restore", "mv", "offline"]) {
      if (fail === "offline") await source("stop", "db");
      const failure =
        fail === "offline"
          ? ""
          : fail + "() { echo injected-" + fail + "; return 1; }\n";
      const message = await source(
        "run",
        "--rm",
        "--no-deps",
        "-T",
        "--entrypoint",
        "sh",
        "backup",
        "-ec",
        failure + 'sleep() { echo waited "$1"; kill -TERM $$; }\n' + script,
      );
      assert.match(message, /Backup failed\. Previous dumps retained\./);
      if (fail !== "offline") assert(message.includes("injected-" + fail));
      assert.match(message, /waited 3600/);
      assert.deepEqual(await onlyDump(oldDir), first);
      assert.deepEqual(
        (await readdir(oldDir)).sort(),
        [first.name, "feedbackland-manual.dump"].sort(),
      );
    }
    await source(...start, "db");
    const snapshotAt = Date.now();
    await source("start", "backup");
    const final = await onlyDump(oldDir, first.name);
    await source("stop", "backup");
    const metadata = await sql(
      "db",
      `
      select json_build_object('database',current_database(), 'applicationSchema',current_schema(),
        'postgresVersion',current_setting('server_version_num'),
        'vectorVersion',extversion, 'vectorSchema',extnamespace::regnamespace::text,
        'board',"platformTitle", 'setupAt',"setupCompletedAt")
      from settings,pg_extension where settings.id=1 and extname='vector'`,
    );
    const contents = await source(
      "run",
      "--rm",
      "--no-deps",
      "-T",
      "--entrypoint",
      "pg_restore",
      "backup",
      "--list",
      "/backups/" + final.name,
    );
    await source("stop", "db");
    assert.equal(
      await docker("inspect", "--format", "{{.State.ExitCode}}", container),
      "0",
    );
    await source("rm", "-f", "-v", "backup");
    assert.equal(await readFile(sentinel, "utf8"), "untouched");
    const oldVolume = await source("ps", "-aq", "db");
    const oldState = () =>
      docker(
        "inspect",
        "--format",
        "{{.State.Status}} {{range .Mounts}}{{.Name}}{{end}}",
        oldVolume,
      );
    const old = await oldState();
    assert.equal(old, "exited " + project + "_db");

    const started = Date.now();
    const recovered = await recoverBundle(
      cwd,
      join(oldDir, final.name),
      final.hash,
      metadata,
      contents,
      image,
      identity.version,
      auth,
      { POSTGRES_PASSWORD: env.POSTGRES_PASSWORD },
      copy && { copy, snapshotAt },
    );
    // A replacement platform initially supplies a different secret. Replace
    // that value with the one from the bundle before starting any app replica.
    env.P13_AUTH = randomBytes(32).toString("hex");
    assert(env.P13_AUTH !== recovered.auth);
    env.POSTGRES_PASSWORD = recovered.environment.POSTGRES_PASSWORD;
    await target(...start, "db-next");
    const pgMajor = await target(
      "exec",
      "-T",
      "db-next",
      "sh",
      "-ec",
      'cat "$PGDATA/PG_VERSION"',
    );
    assert.equal(pgMajor, "18");
    assert.equal(
      await sql(
        "db-next",
        "select count(*) from pg_tables where schemaname='public'",
      ),
      "0",
    );
    async function restore(db: string, path: string) {
      await target(
        "run",
        "--rm",
        "--no-deps",
        "-T",
        "--volume",
        path + ":/restore.dump:ro",
        "--entrypoint",
        "pg_restore",
        "backup-next",
        "--host",
        db,
        "-d",
        "feedbackland",
        "--no-owner",
        "--no-privileges",
        "--no-comments",
        "--single-transaction",
        "--exit-on-error",
        "/restore.dump",
      );
      assert.equal(await sql(db, snapshot), expected);
    }
    await restore("db-next", recovered.dump);
    env.P13_AUTH = recovered.auth;
    assert.equal(await oldState(), old);
    // Exercise rollback before accepting a single application write.
    await target("stop", "db-next");
    await source(...start, "db");
    assert.equal(
      await sql("db", "show server_version_num").then((v) => v.slice(0, 2)),
      "17",
    );
    assert.equal(await sql("db", snapshot), expected);
    await source("stop", "db");
    assert.equal(await oldState(), old);

    async function verifyBoard(compose: typeof target, rotated = false) {
      await compose(...start, "app");
      const base = await appUrl(compose);
      await waitForDockerNetwork();
      const page = await browser.newPage();
      try {
        await page.goto(base);
        await signIn(page, "admin@fixture.invalid");
        const status = await page.request.get(base + "/api/trpc/getAiStatus");
        assert.equal(status.status(), 200);
        const state = (await status.json()).result.data.json;
        assert.equal(state.keySource, "stored");
        assert.equal(state.unreadable, rotated);
        assert.equal(state.canEnable, !rotated);
        assert.equal(state.enabled, false);
        assert.equal(state.last4, key.slice(-4));
        await restoredSearch(page, token, postId);
        const restored = await fetch(base + url);
        assert.equal(restored.status, 200);
        assert.equal(
          hash(Buffer.from(await restored.arrayBuffer())),
          attachment,
        );
      } finally {
        await page.close();
      }
      await compose("stop", "app");
    }
    await verifyBoard(target);
    const localRestoreMs = Date.now() - started;
    await target("up", "-d", "--pull", "never", "backup-next");
    const scheduled = await onlyDump(newDir);
    await target("stop", "backup-next");
    await target("rm", "-f", "-v", "backup-next");
    assert.deepEqual(await onlyDump(oldDir), final);
    await target(...start, "proof");
    await restore("proof", join(newDir, scheduled.name));
    const transient =
      "select (select count(*) from auth_session)+(select count(*) from auth_verification)+(select count(*) from admin_invites)";
    assert(Number(await sql("proof", transient)) >= 4);
    const rotation = await readFile(
      "scripts/ops/rotate-restored-auth.sql",
      "utf8",
    );
    const rotate = (board: string) =>
      command(
        "docker",
        [
          "compose",
          "-p",
          project,
          "-f",
          "compose.yml",
          "-f",
          overlay,
          "-f",
          "test.yml",
          "-f",
          "pinned.yml",
          "exec",
          "-T",
          "proof",
          "psql",
          "-Xq",
          "-U",
          "postgres",
          "-d",
          "feedbackland",
          "-v",
          "expected_database=feedbackland",
          "-v",
          "expected_board=" + board,
        ],
        { cwd, env, input: rotation },
      );
    await assert.rejects(rotate("Other board"), /Wrong database or board/);
    assert(Number(await sql("proof", transient)) >= 4);
    await rotate("Fixture board");
    assert.equal(await sql("proof", transient), "0");
    await writeFile(
      join(cwd, "proof.yml"),
      [
        "services:",
        "  app:",
        "    depends_on: !override",
        "      proof: {condition: service_healthy}",
        "    environment:",
        "      DATABASE_URL: postgres://postgres:$POSTGRES_PASSWORD@proof:5432/feedbackland",
        "      BETTER_AUTH_SECRET: $P13_ROTATED",
      ].join("\n"),
    );
    await verifyBoard(
      config(overlay, "test.yml", "pinned.yml", "proof.yml"),
      true,
    );
    assert.equal(await oldState(), old);
    return {
      invalid,
      failures: [
        "dump",
        "archive read",
        "rename",
        "database offline",
        "copy",
        "remote checksum",
      ],
      retention: 1,
      mode: "0600",
      postgres: [17, 18],
      oldVolume: "stopped after rollback drill",
      firstScheduledRestore: "passed",
      encryptedRoundTrip: copy
        ? "off-host age, inventory and dump checksum verified"
        : "local age, inventory and dump checksum verified",
      passwordLogin: true,
      exactSearch: true,
      attachmentHashMatched: true,
      injectedSecret:
        "stored key readable after preservation, reconnection required after rotation",
      rotatedSessionsAndInvites: "revoked",
      localRestoreMs,
    };
  } finally {
    await browser.close();
    if (initialized)
      await target(
        "--profile",
        "*",
        "down",
        "--volumes",
        "--remove-orphans",
        "--timeout",
        "3",
      );
    await rm(cwd, { recursive: true, force: true });
  }
}
