// Local rehearsals of the configuration delivered to each application.
// Only the verified CI image runs. No accounts, catalogue imports or public installs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { relay } from "./relay";
import { waitForDockerNetwork } from "./docker-network";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright";
import { escapeFeedbackText } from "../../lib/feedback-text";
import { targetEnvironments } from "../../ci/target-environments.mjs";
import { validateCode } from "../../lib/config";
import { command, eventually, toolEnvironment } from "./run";
import {
  assertCurrentBuild,
  submitSetup,
  fixturePassword,
} from "./setup-browser";
import { verifyWidgetMigration } from "./widget-migration";
import { verifySecureCopy } from "./widget-instructions";

type Env = Record<string, string>;
type Target = { name: string; app: Env; db: Env; alias: string };
const docker = (...args: string[]) =>
  command("docker", args, { timeout: 180000 });

async function ingress(dir: string, hostDir: string) {
  // Read the two files from the build artifact before accepting any requests.
  // The HTTP handler can only select one of these buffers.
  const entries = await readdir(hostDir, { withFileTypes: true });
  assert(entries.some((e) => e.isFile() && e.name === "index.html"));
  assert(entries.some((e) => e.isDirectory() && e.name === "assets"));
  const assets = await readdir(join(hostDir, "assets"), {
    withFileTypes: true,
  });
  assert.equal(assets.length, 1);
  const [script] = assets;
  assert(script.isFile() && /^index-[\w-]+\.js$/.test(script.name));
  const scriptPath = "/assets/" + script.name;
  const html = await readFile(join(hostDir, "index.html"));
  assert(html.includes('src="' + scriptPath + '"'));
  const js = await readFile(join(hostDir, "assets", script.name));
  const key = join(dir, "test.key"),
    cert = join(dir, "test.crt");
  await command("openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=board.example.test",
    "-addext",
    "subjectAltName=DNS:board.example.test,DNS:custom.example.test,DNS:host.independent.test",
    "-keyout",
    key,
    "-out",
    cert,
  ]);
  const upstream = { port: 0, header: "x-forwarded-for", address: "192.0.2.1" };
  const migration: { js?: string } = {};
  // Keep diagnostics bounded and free of URLs, payloads and setup values.
  const events: string[] = [];
  const record = (event: string) => {
    if (events.length === 30) events.shift();
    events.push(event);
  };
  const proxyError = (phase: string, error: NodeJS.ErrnoException) => {
    record(
      phase + "-" + (error.code?.match(/^E[A-Z_]{1,48}$/)?.[0] ?? "other"),
    );
  };
  const server = createServer(
    {
      keepAliveTimeout: 120_000,
      key: await readFile(key),
      cert: await readFile(cert),
    },
    (req, res) => {
      const host = req.headers.host?.split(":")[0];
      if (host === "host.independent.test") {
        if (req.method !== "GET") return res.writeHead(405).end();
        // Use the real TLS listener for both origins. Browser network-zone
        // checks apply to the embedding document as well as the board.
        if (
          migration.js &&
          ["/drawer", "/popover", "/legacy.js"].includes(req.url ?? "")
        ) {
          const script = req.url === "/legacy.js";
          res.writeHead(200, {
            "Content-Type": script ? "text/javascript" : "text/html",
            "Cross-Origin-Opener-Policy": "same-origin",
            "Cache-Control": "no-store",
          });
          return res.end(
            script
              ? migration.js
              : '<main></main><script type="module" src="/legacy.js"></script>',
          );
        }
        const isScript = req.url === scriptPath;
        if (!isScript && req.url !== "/" && req.url !== "/index.html")
          return res.writeHead(404).end();
        res.setHeader(
          "Content-Type",
          isScript ? "text/javascript" : "text/html",
        );
        res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
        res.end(isScript ? js : html);
        return;
      }
      if (
        !upstream.port ||
        !["board.example.test", "custom.example.test"].includes(host ?? "")
      )
        return res.writeHead(503).end();
      // The local proxy controls the selected header. Supply different values
      // on every other path so a silent fallback cannot pass the session check.
      relay(req, res, upstream.port, proxyError, {
        "x-forwarded-proto": "https",
        "x-forwarded-host": req.headers.host,
        "true-client-ip": "192.0.2.70",
        "x-real-ip": "192.0.2.71",
        "x-forwarded-for": "192.0.2.72",
        [upstream.header]: upstream.address,
      });
    },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const bound = server.address();
  assert(bound && typeof bound !== "string");
  const base = "https://board.example.test:" + bound.port;
  return {
    server,
    migration,
    events,
    record,
    upstream,
    base,
    custom: "https://custom.example.test:" + bound.port,
    host: "https://host.independent.test:" + bound.port,
  };
}

async function originChecks(
  page: Page,
  base: string,
  source: string,
  header: string,
) {
  await page.goto(base + "/admin/system");
  await page.getByText("Board address " + base + " (" + source + ")").waitFor();
  await page.getByText(header, { exact: true }).first().waitFor();
  for (const id of ["google", "microsoft", "oidc"]) {
    await page
      .getByText(base + "/api/auth/callback/" + id, { exact: true })
      .waitFor();
  }
  await verifySecureCopy(page, base);
}

async function emailSignIn(page: Page, origin: string) {
  await page.goto(origin + "/");
  return page.evaluate(async (password) => {
    const reply = await fetch("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "admin@fixture.invalid", password }),
    });
    const body = await reply.json();
    const session = await fetch("/api/auth/get-session").then((r) => r.json());
    return {
      status: reply.status,
      invalidOrigin: body?.code === "INVALID_ORIGIN",
      admin: session?.user?.role === "admin",
    };
  }, fixturePassword);
}

async function submit(page: Page, base: string, host: string) {
  await page.goto(host);
  assert.deepEqual(
    await page.evaluate(async () => [
      (await fetch("/assets/unknown.js")).status,
      (await fetch("/index.html?unrecognized")).status,
      (await fetch("/", { method: "POST" })).status,
    ]),
    [404, 404, 405],
  );
  await page.getByLabel("Board origin").fill(base);
  await page.getByRole("button", { name: "Load widgets" }).click();
  let requests = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url() === base + "/api/feedback/create")
      requests++;
  });
  await page.getByRole("button", { name: "Open popover" }).click();
  // The text box must not turn JSX examples or entity names into markup.
  const post = "Review <Button> &copy; " + randomUUID();
  await page.locator("textarea").fill(post);
  await page.getByRole("button", { name: "Submit feedback" }).click();
  await page.getByText("Feedback received", { exact: false }).waitFor();
  assert.equal(requests, 1);
  return post;
}

// Keep a second, independent setup form open across the first claim and
// replacement. Redirecting a fresh GET alone cannot prove the code was spent.
async function competingSetup(
  page: Page,
  base: string,
  setup: string,
  identity: string,
) {
  await page.goto(base + "/setup");
  await assertCurrentBuild(page, page.mainFrame(), base, identity);
  const code = page.getByLabel("Setup code", { exact: true });
  await code.fill(setup);
  await page.getByLabel("Board name", { exact: true }).fill("Other board");
  await page
    .getByLabel("Your name", { exact: true })
    .fill("Another administrator");
  await page.getByLabel("Email", { exact: true }).fill("other@fixture.invalid");
  await page
    .getByLabel("Password", { exact: true })
    .fill("Another-password-42");
  return async () => {
    await page.bringToFront();
    await assertCurrentBuild(page, page.mainFrame(), base, identity);
    assert(
      (await code.inputValue()) === setup,
      "Missing setup code on retained form",
    );
    const [reply] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url() === base + "/setup" &&
          r.request().method() === "POST" &&
          !!r.request().headers()["next-action"],
      ),
      page.getByRole("button", { name: "Create board", exact: true }).click(),
    ]);
    assert.equal(reply.status(), 200);
    assert(
      !(await reply.headersArray()).some(
        (h) =>
          h.name.toLowerCase() === "set-cookie" &&
          h.value.includes("session_token="),
      ),
    );
    await page
      .getByRole("alert")
      .filter({ hasText: "Setup could not be completed." })
      .waitFor();
    assert.equal(
      await page.evaluate(async () =>
        (await fetch("/api/auth/get-session")).json(),
      ),
      null,
    );
    assert(
      !(await page.context().cookies(base)).some((c) =>
        c.name.includes("session_token"),
      ),
    );
  };
}

async function installation(
  target: Target,
  edge: Awaited<ReturnType<typeof ingress>>,
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  pg: string,
  image: string,
  identity: string,
) {
  const { name, app, db, alias } = target;
  const { base, custom, host, upstream, events, record } = edge;
  events.length = 0;
  const network = "fixture-" + randomUUID(),
    volume = network + "-data",
    web = network + "-app",
    storage = network + "-pg";
  const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
  const isolatedPage = async () => {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      serviceWorkers: "block",
    });
    context.on("requestfailed", (r) => {
      const code =
        r.failure()?.errorText.match(/^net::ERR_[A-Z_]{1,60}$/)?.[0] ??
        "unknown";
      record(r.resourceType() + "-" + code);
    });
    context.on("response", (r) => {
      const resource = r.request().resourceType();
      const path = new URL(r.url()).pathname;
      const label =
        [
          "/",
          "/setup",
          "/api/auth/get-session",
          "/api/settings",
          "/admin/activity",
          "/admin/settings/ai",
        ].find((p) => p === path) ??
        (path.includes("getFeedbackPosts") ? "board-posts" : resource);
      if (label !== resource || resource === "document" || r.status() >= 400)
        record(label + "-" + r.status());
    });
    context.on("weberror", () => record("page-error"));

    contexts.push(context);
    await context.route("**/*", (route) =>
      [base, host, custom].includes(new URL(route.request().url()).origin)
        ? route.continue()
        : route.abort(),
    );

    return context.newPage();
  };
  const run = async (
    container: string,
    ref: string,
    env: Env,
    args: string[],
  ) => {
    const names = Object.keys(env);
    for (const key of names)
      assert(
        /^(?:PORT|HOSTNAME|NODE_ENV|KEEP_ALIVE_TIMEOUT|NEXT_TELEMETRY_DISABLED|DATABASE_URL|BOARD_DATABASE_URL|POSTGRES_DB|POSTGRES_PASSWORD|APP_URL|SETUP_CODE|BETTER_AUTH_SECRET|CLIENT_IP_HEADER|MAX_IMAGE_STORAGE_BYTES|RENDER_EXTERNAL_URL|RAILWAY_PUBLIC_DOMAIN|RAILWAY_HEALTHCHECK_TIMEOUT_SEC|SERVICE_URL_APP_3000)$/.test(
          key,
        ),
      );
    await command(
      "docker",
      [
        "run",
        "--detach",
        "--name",
        container,
        "--network",
        network,
        ...names.flatMap((k) => ["--env", k]),
        ...args,
        ref,
      ],
      { env, timeout: 180000 },
    );
  };
  const sql = (q: string) =>
    docker(
      "exec",
      storage,
      "psql",
      "-X",
      "-U",
      "postgres",
      "-d",
      "feedbackland",
      "-v",
      "ON_ERROR_STOP=1",
      "-Atqc",
      q,
    );
  const startDatabase = async () => {
    await run(storage, pg, db, [
      "--network-alias",
      alias,
      "--mount",
      "type=volume,source=" + volume + ",target=/var/lib/postgresql",
    ]);
    await eventually(
      () =>
        docker(
          "exec",
          storage,
          "pg_isready",
          "-h",
          "127.0.0.1",
          "-U",
          "postgres",
          "-d",
          "feedbackland",
        ),
      (s) => s.includes("accepting connections"),
    );
  };
  const start = async (env: Env) => {
    await run(web, image, env, [
      "--pull",
      "never",
      "--publish",
      "127.0.0.1::3000",
    ]);
    assert.equal(await docker("inspect", "--format", "{{.Image}}", web), image);
    const binding = await docker("port", web, "3000/tcp");
    assert.match(binding, /^127\.0\.0\.1:\d+$/);
    upstream.port = Number(binding.split(":")[1]);
    const local = "http://127.0.0.1:" + upstream.port;
    await eventually(
      () =>
        fetch(local + "/api/health", {
          signal: AbortSignal.timeout(2400),
        }).then((r) => r.status),
      (n) => n === 200,
      90000,
    );
    const settings = await fetch(local + "/api/settings", {
      headers: {
        host: new URL(base).host,
        "x-forwarded-host": new URL(base).host,
        "x-forwarded-proto": "https",
      },
      signal: AbortSignal.timeout(5000),
    }).then((r) => r.json());
    assert.equal(settings.buildIdentity, identity);
    assert.equal(settings.appUrl, env.APP_URL ?? base);
    await waitForDockerNetwork();
    return docker("logs", web);
  };
  const stop = async (...containers: string[]) => {
    upstream.port = 0;
    for (const id of containers) {
      await docker("stop", id);
      await docker("rm", "-v", id);
    }
  };
  let stage = "prepare",
    created = false,
    mounted = false;
  try {
    upstream.header = app.CLIENT_IP_HEADER ?? "x-forwarded-for";
    upstream.address = "192.0.2.1";
    await docker("network", "create", network);
    created = true;
    await docker("volume", "create", volume);
    mounted = true;
    stage = "first boot";
    await startDatabase();
    const log = await start(app);
    const logged = Array.from(
      log.matchAll(/Setup code \(keep private\): ([0-9a-f]{64})/g),
    );
    const auto = name === "zeabur" || name === "casaos";
    assert.equal(logged.length, auto ? 1 : 0);
    assert.equal(!!app.SETUP_CODE, !auto);
    const setup = validateCode(
      "SETUP_CODE",
      auto ? logged[0][1] : app.SETUP_CODE,
    );
    assert(setup && setup !== db.POSTGRES_PASSWORD);
    for (const secret of [
      app.SETUP_CODE,
      app.BETTER_AUTH_SECRET,
      db.POSTGRES_PASSWORD,
    ])
      if (secret)
        assert(!log.includes(secret), "Unexpected credential in startup log");
    const managed = name === "render" || name === "railway";
    assert.equal(!!app.BETTER_AUTH_SECRET, managed);
    if (managed)
      assert(
        validateCode("BETTER_AUTH_SECRET", app.BETTER_AUTH_SECRET) !== setup,
      );
    stage = "concurrent setup form";
    const other = await isolatedPage();
    const checkRefusal = await competingSetup(other, base, setup, identity);
    stage = "claim";
    const page = await isolatedPage();
    await submitSetup(page, base, setup, undefined, true, identity);
    const checkSecrets = async () => {
      assert.equal(
        await sql(
          'select ("setupCode" is null)::int||\':\'||("authSecret" is null)::int from instance_secret',
        ),
        managed ? "1:1" : "1:0",
      );
    };
    await checkSecrets();
    if (managed) {
      stage = "initial origin";
      await originChecks(
        page,
        base,
        name === "render" ? "RENDER_EXTERNAL_URL" : "APP_URL",
        upstream.header,
      );
      assert.equal(
        await sql(
          "select count(*) from auth_session where \"ipAddress\"='192.0.2.1'",
        ),
        "1",
      );
    }
    // Follow the operator journey. Restart after claiming, then restart
    // again after the first post. Retain the volume, never the containers.
    const next = { ...app };
    if (name !== "umbrel") delete next.SETUP_CODE;
    const replace = async () => {
      await page.goto("about:blank");
      await stop(web, storage);
      await startDatabase();
      const log = await start(next);
      assert(
        !log.includes("Setup code (keep private)") && !log.includes(setup),
      );
      await checkSecrets();
    };
    stage = "replace after setup";
    await replace();
    stage = "refuse consumed setup code";
    await checkRefusal();
    await other.context().close();
    await page.bringToFront();
    assert.equal(await sql('select count(*) from "user"'), "1");
    assert.equal(
      await sql("select email from \"user\" where role='admin'"),
      "admin@fixture.invalid",
    );
    assert.equal(
      await sql('select "platformTitle" from settings'),
      "Fixture board",
    );
    assert.equal(await sql("select count(*) from auth_session"), "1");

    stage = "cross-site post";
    const post = await submit(page, base, host);
    const postId = await sql("select id from feedback");
    assert.match(
      postId,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    assert.equal(await sql("select count(*) from feedback"), "1");
    assert.equal(
      await sql("select description from feedback"),
      escapeFeedbackText(post),
    );
    assert.equal(await sql('select "plainText" from feedback'), post);

    stage = "replace after post";
    await replace();
    assert.equal(await sql("select count(*) from feedback"), "1");
    assert.equal(await sql("select id from feedback"), postId);
    stage = "restored board document";
    const document = await page.goto(base + "/");
    assert.equal(document?.status(), 200);
    assert.equal(page.url(), base + "/");
    stage = "restored board settings";
    await assertCurrentBuild(page, page.mainFrame(), base, identity);
    stage = "restored session";
    assert(
      await page.evaluate(
        async () =>
          (await fetch("/api/auth/get-session").then((r) => r.json()))?.user
            ?.role === "admin",
      ),
    );

    stage = "restored card";
    await page
      .locator('[data-post-id="' + postId + '"]')
      .filter({ hasText: post })
      .waitFor();
    if (managed) {
      stage = "domain before override";
      upstream.address = "192.0.2.2";
      assert.deepEqual(await emailSignIn(page, custom), {
        status: 403,
        invalidOrigin: true,
        admin: false,
      });
      assert.equal(await sql("select count(*) from auth_session"), "1");
      await page.goto("about:blank");
      stage = "domain after override";
      await stop(web);
      await start({ ...next, APP_URL: custom });
      assert.deepEqual(await emailSignIn(page, custom), {
        status: 200,
        invalidOrigin: false,
        admin: true,
      });
      await originChecks(page, custom, "APP_URL", upstream.header);
      assert.equal(
        await sql(
          "select count(distinct \"ipAddress\") from auth_session where \"ipAddress\" in ('192.0.2.1','192.0.2.2')",
        ),
        "2",
      );
    }
    if (name === "dokploy" && process.env.TEST_WIDGET_MIGRATION === "true") {
      stage = "2.x widget migration";
      await verifyWidgetMigration(browser, base, host, sql, edge.migration);
    }
    console.log(
      "TARGET_REHEARSAL=" +
        JSON.stringify({
          name,
          image,
          pg,
          setup: setup.length === 44 ? "base64" : "hex",
          delivery: auto ? "log" : "injected",
          replacement: true,
          replacements: 2,
          staleSetupRefused: true,
          session: true,
          post: true,
          customDomain: managed,
          clientAddresses: managed ? 2 : 0,
        }),
    );
  } catch (error) {
    // Docker logs and browser call details can include generated credentials.
    const location =
      error instanceof Error
        ? error.stack?.match(
            /(?:target-installations|setup-browser|widget-migration|v3-auth)\.ts:\d+:\d+/,
          )?.[0]
        : undefined;
    const reason =
      error instanceof Error
        ? (error.message.match(
            /net::ERR_[A-Z_]{1,60}|strict mode violation|Execution context was destroyed|has been closed|Timeout \d+ms exceeded|interrupted by another navigation|Test ended|is detached/,
          )?.[0] ??
          ["Error", "AssertionError", "TypeError", "TimeoutError"].find(
            (k) => error.name === k,
          ))
        : undefined;
    throw new Error(
      name +
        " failed during " +
        stage +
        " (" +
        (reason ?? "unknown") +
        ") at " +
        (location ?? "unknown line") +
        " events=" +
        JSON.stringify(events),
    );
  } finally {
    upstream.port = 0;
    await Promise.all(contexts.map((c) => c.close().catch(() => {})));
    if (created) {
      for (const id of [web, storage])
        await docker("rm", "-fv", id).catch(() => {});
      await Promise.all([
        mounted && docker("volume", "rm", volume),
        docker("network", "rm", network),
      ]);
    }
  }
}

async function main() {
  const [hostDir, ...extra] = process.argv.slice(2);
  assert(hostDir && !extra.length);
  const record = JSON.parse(await readFile("amd64.json", "utf8"));
  assert.equal(record.sourceCommit, process.env.SOURCE_COMMIT);
  assert.match(record.configDigest, /^sha256:[a-f0-9]{64}$/);
  const dir = await mkdtemp(join(tmpdir(), "target-rehearsal-"));
  try {
    const edge = await ingress(dir, hostDir);
    try {
      const { pg, targets } = targetEnvironments(edge.base);
      const browser = await chromium.launch({
        env: toolEnvironment() as Record<string, string>,
        args: [
          "--host-resolver-rules=MAP *.test 127.0.0.1",
          "--no-proxy-server",
          "--test-third-party-cookie-phaseout",
        ],
      });
      try {
        if (process.env.TEST_WIDGET_MIGRATION === "true")
          assert.equal(
            targets.filter((t: Target) => t.name === "dokploy").length,
            1,
          );
        for (const target of targets)
          await installation(
            target,
            edge,
            browser,
            pg,
            record.configDigest,
            record.artifactId + ":" + record.architecture,
          );
      } finally {
        await browser.close();
      }
    } finally {
      edge.server.close();
      edge.server.closeAllConnections();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
