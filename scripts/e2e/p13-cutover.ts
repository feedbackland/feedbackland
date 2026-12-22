import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, request, type IncomingHttpHeaders } from "node:http";
import {
  chromium,
  type Frame,
  type Page,
  type Request,
  type Response,
} from "playwright";
import { command, eventually, toolEnvironment } from "./run";
import { submitSetup, fixturePassword } from "./setup-browser";
import { recoverForm } from "./social-recovery-browser";

const pg =
  "pgvector/pgvector@sha256:2358fcba361ed2233a5ed81b5fe4ca779ccb304120ce531a3bf51c0ed7e2bc11";

async function checkCutover() {
  const [first, second, lifecycle] = process.argv.slice(2);
  if (lifecycle) assert(["rehearsal", "published"].includes(lifecycle));
  const baseline =
    lifecycle === "published"
      ? process.env.BASELINE_COMMIT
      : process.env.SOURCE_COMMIT;
  if (lifecycle === "published") assert.match(baseline ?? "", /^[a-f0-9]{40}$/);
  for (const id of [first, second]) assert.match(id, /^sha256:[0-9a-f]{64}$/);
  assert.notEqual(first, second);
  const docker = (...args: string[]) =>
    command("docker", args, { timeout: 180000 });
  const network = "p13-cutover-" + randomUUID().slice(0, 10);
  const password = randomBytes(24).toString("hex");
  const setup = randomBytes(32).toString("hex");
  const recovery = randomBytes(32).toString("hex");
  const email = "admin@fixture.invalid";
  const newPassword = "Restored-" + randomBytes(12).toString("hex");
  const owned = new Set<string>();
  let serial = 0;
  const run = async (...args: string[]) => {
    // Docker includes pull progress in the combined output on a fresh host.
    // Select the exact container by our private name, even on a cold pull.
    const name = network + "-" + ++serial;
    await docker("run", "-d", "--network", network, "--name", name, ...args);
    owned.add(name);
    return name;
  };
  let ports: number[] = [];
  let cohort: string[] = [];
  // Alternate every request within each class. Background polling and assets
  // cannot accidentally place both the original form and its action on A.
  const traces: { form: number[]; rsc: number[]; document: number[] }[] = [];
  let assets = 0;
  // This proxy outlives every replica. Keep browser sockets on the proxy
  // through a slow drain. Each upstream gets its own, single-request socket.
  const endToEnd = (headers: IncomingHttpHeaders) => {
    const forwarded = { ...headers };
    for (const name of [
      ...(headers.connection ?? "").toLowerCase().split(","),
      "connection",
      "keep-alive",
      "proxy-connection",
      "te",
      "trailer",
      "transfer-encoding",
      "upgrade",
    ])
      delete forwarded[name.trim()];
    return forwarded;
  };
  const proxyFailures = new Map<string, number>();
  const recordFailure = (stage: string, error: NodeJS.ErrnoException) => {
    const code = /^E[A-Z_]{1,48}$/.test(error.code ?? "")
      ? error.code
      : "other";
    const key = stage + "-" + code;
    proxyFailures.set(key, (proxyFailures.get(key) ?? 0) + 1);
  };
  const proxy = createServer(
    { keepAliveTimeout: 120_000 },
    (incoming, outgoing) => {
      if (!ports.length) {
        outgoing.writeHead(503, { "Cache-Control": "no-store" }).end();
        return;
      }
      const route = traces.at(-1)!;
      const series = incoming.headers["next-action"]
        ? route.form
        : incoming.headers.rsc === "1"
          ? route.rsc
          : incoming.headers["sec-fetch-dest"] === "document"
            ? route.document
            : null;
      const slot = series
        ? (series.length + (series === route.form ? 1 : 0)) % 2
        : assets++ % 2;
      series?.push(slot);
      const upstream = request(
        {
          // A stopped cohort's sockets must never serve the next cohort, even
          // if Docker immediately reassigns the same loopback ports.
          agent: false,
          host: "127.0.0.1",
          port: ports[slot],
          method: incoming.method,
          path: incoming.url,
          headers: { ...endToEnd(incoming.headers), connection: "close" },
        },
        (response) => {
          outgoing.writeHead(
            response.statusCode ?? 502,
            endToEnd(response.headers),
          );
          response.on("error", (error) => {
            if (!outgoing.destroyed) recordFailure("response", error);
            outgoing.destroy();
          });
          response.pipe(outgoing);
        },
      );
      upstream.on("error", (error) => {
        if (outgoing.destroyed) return;
        recordFailure("request", error);
        if (outgoing.headersSent) outgoing.destroy();
        else outgoing.writeHead(502).end();
      });
      incoming.on("aborted", () => upstream.destroy());
      outgoing.on("close", () => {
        if (!outgoing.writableFinished) upstream.destroy();
      });
      incoming.pipe(upstream);
    },
  );
  const browser = await chromium.launch({
    env: toolEnvironment() as Record<string, string>,
  });
  let created = false;
  try {
    await docker("network", "create", network);
    created = true;
    const database = await run(
      "--network-alias",
      "db",
      "--tmpfs",
      "/var/lib/postgresql",
      "-e",
      "POSTGRES_PASSWORD=" + password,
      "-e",
      "POSTGRES_DB=feedbackland",
      pg,
    );
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    const address = proxy.address();
    assert(address && typeof address === "object");
    const base = "http://127.0.0.1:" + address.port;
    const replace = async (id: string) => {
      ports = [];
      for (const container of cohort) {
        await docker("stop", "-t", "5", container);
        await docker("rm", "--volumes", container);
        owned.delete(container);
      }
      cohort = [];
      const next = [];
      let identity;
      for (let i = 0; i < 2; i++) {
        const container = await run(
          "--pull",
          "never",
          "-p",
          "127.0.0.1::3000",
          "--read-only",
          "--cap-drop",
          "ALL",
          "--security-opt",
          "no-new-privileges",
          "--tmpfs",
          "/tmp:size=64m",
          "--tmpfs",
          "/app/.next/cache:size=64m",
          "-e",
          "DATABASE_URL=postgres://postgres:" +
            password +
            "@db:5432/feedbackland",
          "-e",
          "APP_URL=" + base,
          "-e",
          "SETUP_CODE=" + setup,
          "-e",
          "RECOVERY_CODE=" + recovery,
          id,
        );
        cohort.push(container);
        assert.equal(
          await docker("inspect", "--format", "{{.Image}}", container),
          id,
        );
        const port = Number(
          (await docker("port", container, "3000/tcp")).match(
            /^127\.0\.0\.1:(\d+)$/,
          )?.[1],
        );
        assert(port);
        await eventually(
          () =>
            fetch("http://127.0.0.1:" + port + "/api/health", {
              signal: AbortSignal.timeout(2000),
            }).then((r) => r.status),
          (n) => n === 200,
          90000,
        );
        const got = JSON.parse(
          await docker("exec", container, "cat", "build-identity.json"),
        );
        assert.equal(
          await docker("exec", container, "cat", ".next/BUILD_ID"),
          got.artifactId,
          "Standalone server and build record differ",
        );
        // Check the running code independently of the file copied into the
        // image. Cached server layers can otherwise mask a failed cutover.
        const api = async (route: string) => {
          const response = await fetch(
            "http://127.0.0.1:" + port + "/api/" + route,
            {
              signal: AbortSignal.timeout(10000),
              cache: "no-store",
            },
          );
          assert.equal(response.status, 200);
          return response.json();
        };
        assert.equal((await api("health")).version, got.version);
        assert.equal(
          (await api("settings")).buildIdentity,
          got.artifactId + ":" + got.architecture,
          "Replica advertised the wrong server build",
        );
        if (identity) assert.deepEqual(got, identity);
        const commit = id === first ? baseline : process.env.SOURCE_COMMIT;
        if (commit) assert.equal(got.sourceCommit, commit);
        if (id === first && lifecycle === "published") {
          assert.equal(got.artifactId, process.env.BASELINE_ARTIFACT);
          assert.match(got.version, /^1\.0\.0-rc\.1\+/);
        }
        identity = got;
        next.push(port);
      }
      traces.push({ document: [], form: [], rsc: [] });
      ports = next;
      return identity;
    };
    const storageClean = async (page: Page) => {
      const safe = await page.evaluate(
        (values) => {
          const stored = JSON.stringify([localStorage, sessionStorage]);
          return values.every((v) => !stored.includes(v));
        },
        [setup, recovery, fixturePassword, newPassword],
      );
      assert(safe, "Installation secret persisted by the browser");
    };
    const settingsPath = (response: { url(): string }) =>
      response.url() === base + "/api/settings";
    const poll = async (page: Page, frame: Frame, expected: string) => {
      // The load event can precede hydration. Observe a real provider poll
      // from this document before typing or draining its replicas.
      const [response] = await Promise.all([
        page.waitForResponse(
          (response) => settingsPath(response) && response.frame() === frame,
          { timeout: 15000 },
        ),
        frame.evaluate(() =>
          window.dispatchEvent(new Event("feedbackland-settings")),
        ),
      ]);
      assert.equal(response.status(), 200);
      assert.equal((await response.json()).buildIdentity, expected);
      assert.equal(
        await frame
          .getByRole("button", { name: "Reload", exact: true })
          .count(),
        0,
        "Reload kept the old client",
      );
    };
    const ready = async (page: Page, expected: string) => {
      await poll(page, page.mainFrame(), expected);
      assert.equal(
        await page.locator('form input[name="buildIdentity"]').inputValue(),
        expected,
      );
    };
    const fill = async (page: Page, initial: boolean) => {
      const field = (name: string) => page.getByLabel(name, { exact: true });
      await field(initial ? "Setup code" : "Recovery code").fill(
        initial ? setup : recovery,
      );
      if (initial) {
        await field("Board name").fill("Fixture board");
        await field("Your name").fill("Fixture admin");
      }
      await field("Email").fill(email);
      await field(initial ? "Password" : "New password").fill(
        initial ? fixturePassword : newPassword,
      );
      if (!initial)
        await page.getByRole("button", { name: "Review recovery" }).click();
      await storageClean(page);
    };
    // The drawer and top-level form must navigate the expected frame and
    // hydrate on the replacement build. Never log URLs, bodies or headers.
    const reloadDocument = async (
      page: Page,
      frame: Frame,
      url: string,
      verify: () => Promise<void>,
    ) => {
      const failed = new Map<string, number>();
      const count = (key: string) =>
        failed.set(key, (failed.get(key) ?? 0) + 1);
      const failedRequest = (req: Request) => {
        const code = req.failure()?.errorText ?? "";
        count(
          req.resourceType() +
            "-" +
            (/^net::ERR_[A-Z_]{1,60}$/.test(code) ? code : "unknown"),
        );
      };
      const failedResponse = (res: Response) => {
        if (res.status() >= 400)
          count(res.request().resourceType() + "-" + res.status());
      };
      const scriptError = () => count("pageerror");
      page.on("requestfailed", failedRequest);
      page.on("response", failedResponse);
      page.on("pageerror", scriptError);
      let documentStatus: number | undefined;
      try {
        const [document] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.request().isNavigationRequest() &&
              res.frame() === frame &&
              res.request().method() === "GET" &&
              res.url() === url,
          ),
          page.waitForEvent(
            "framenavigated",
            (current) => current === frame && current.url() === url,
          ),
          frame.getByRole("button", { name: "Reload", exact: true }).click(),
        ]);
        documentStatus = document.status();
        assert.equal(documentStatus, 200, "Reload failed");
        await frame.waitForLoadState("load");
        assert.equal(frame.url(), url, "Reload left its route");
        await verify();
      } catch (error) {
        const state = await frame
          .evaluate(() => ({
            ready: document.readyState,
            forms: document.forms.length,
            scripts: document.scripts.length,
            editors: document.querySelectorAll('[role="textbox"]').length,
            passwords: document.querySelectorAll("input[type=password]").length,
            alerts: document.querySelectorAll('[role="alert"]').length,
          }))
          .catch(() => null);
        console.error("Reload diagnostics", {
          surface: frame === page.mainFrame() ? "installation" : "drawer",
          proxyFailures: Object.fromEntries(proxyFailures),
          documentStatus,
          failed: Object.fromEntries(failed),
          state,
        });
        throw error;
      } finally {
        page.off("requestfailed", failedRequest);
        page.off("response", failedResponse);
        page.off("pageerror", scriptError);
      }
    };
    const reload = async (page: Page, expected: string) => {
      const notice = page.getByRole("alert").filter({
        hasText:
          "Reload to verify the current version, then re-enter your code and password.",
      });
      await notice.waitFor();
      assert.equal(await page.locator("input[type=password]").count(), 0);
      await storageClean(page);
      await reloadDocument(page, page.mainFrame(), page.url(), async () => {
        await page.locator("input[type=password]").first().waitFor();
        await ready(page, expected);
      });
      assert.deepEqual(
        await page
          .locator("input[type=password]")
          .evaluateAll((nodes) =>
            nodes.map((n) => (n as HTMLInputElement).value === ""),
          ),
        [true, true],
        "Expected two empty password fields after reload",
      );
      await storageClean(page);
    };
    const stale = async (page: Page, button: string, expected: string) => {
      const trace = traces.at(-1)!;
      const before = trace.form.length;
      assert(
        await page
          .locator("form")
          .evaluate(
            (form) => form instanceof HTMLFormElement && form.checkValidity(),
          ),
        "Installation form must be valid at cutover",
      );
      await page.unroute("**/api/settings");
      const [response] = await Promise.all([
        page.waitForResponse(settingsPath, { timeout: 15000 }),
        page.getByRole("button", { name: button, exact: true }).click(),
      ]);
      assert.equal(response.status(), 200, "Replacement settings unavailable");
      assert.equal((await response.json()).buildIdentity, expected);
      await reload(page, expected);
      assert.equal(trace.form.length, before, "Stale form sent a mutation");
    };
    const original = await replace(first);
    const firstIdentity = original.artifactId + ":" + original.architecture;
    const page = await browser.newPage();
    if (lifecycle) {
      const sql = (statement: string) =>
        docker(
          "exec",
          database,
          "psql",
          "-XAt",
          "-v",
          "ON_ERROR_STOP=1",
          "-U",
          "postgres",
          "-d",
          "feedbackland",
          "-c",
          statement,
        );
      const migration =
        "select count(*) from kysely_migration where name='9999_v3_probe'";
      assert.equal(await sql(migration), "0");
      assert.equal(await sql("select to_regclass('v3_probe') is null"), "t");
      await submitSetup(page, base, setup);
      const description = "Lifecycle persistence " + randomUUID();
      const response = await page.request.post(base + "/api/feedback/create", {
        data: { description },
      });
      assert.equal(response.status(), 201);
      const { id } = await response.json();
      assert.match(id, /^[a-f0-9-]{36}$/);
      const post = 'select "plainText" from feedback where id=\'' + id + "'";
      assert.equal(await sql(post), description);
      const recover = await browser.newPage();
      await recover.goto(base + "/recover");
      await ready(recover, firstIdentity);
      await recover.route("**/api/settings", (route) => route.abort());
      await fill(recover, false);
      const upgraded = await replace(second);
      assert.notEqual(upgraded.sourceTreeHash, original.sourceTreeHash);
      const after = upgraded.artifactId + ":" + upgraded.architecture;
      await stale(recover, "Confirm recovery", after);
      const reads: string[] = [];
      const verifyData = async (stage: "upgrade" | "rollback") => {
        assert.equal(await sql(migration), "1");
        assert.equal(await sql("select count(*) from v3_probe"), "0");
        assert.equal(await sql(post), description);
        const reader = await browser.newPage();
        try {
          // Check a fresh anonymous browser's actual list request. Distinguish
          // navigation, hydration, the public read and rendering failures.
          const [document, list] = await Promise.all([
            reader.goto(base + "/"),
            reader.waitForResponse((response) => {
              const { origin, pathname } = new URL(response.url());
              return (
                origin === base &&
                pathname.startsWith("/api/trpc/") &&
                pathname
                  .slice("/api/trpc/".length)
                  .split(",")
                  .includes("getFeedbackPosts")
              );
            }),
          ]);
          assert.equal(
            document?.status(),
            200,
            stage + " board request failed",
          );
          assert.equal(reader.url(), base + "/", stage + " left the board");
          assert.equal(list.status(), 200, stage + " list request failed");
          const index = new URL(list.url()).pathname
            .split("/")
            .at(-1)!
            .split(",")
            .indexOf("getFeedbackPosts");
          const batch = await list.json();
          const posts = (Array.isArray(batch) ? batch[index] : batch)?.result
            ?.data?.json?.feedbackPosts;
          assert(Array.isArray(posts), stage + " missing public list");
          assert.equal(
            posts.filter((row) => row.id === id).length,
            1,
            stage + " public list lost or duplicated the post",
          );
          const card = reader.locator('[data-post-id="' + id + '"]');
          await card.waitFor({ state: "visible" });
          assert(
            (await card.innerText()).includes(description),
            stage + " rendered content differs",
          );
          reads.push(stage);
        } catch (error) {
          console.error("Lifecycle read failed", stage, {
            renderedPosts: await reader
              .locator("[data-post-id]")
              .count()
              .catch(() => null),
            alerts: await reader
              .getByRole("alert")
              .count()
              .catch(() => null),
          });
          throw error;
        } finally {
          await reader.close();
        }
      };
      await verifyData("upgrade");
      await recover.route("**/api/settings", (route) => route.abort());
      await fill(recover, false);
      assert.deepEqual(await replace(first), original);
      for (const name of cohort)
        assert.match(
          await docker("logs", name),
          /boot\.database-newer-than-image/,
        );
      await stale(recover, "Confirm recovery", firstIdentity);
      await verifyData("rollback");
      assert(traces.slice(1).every((t) => t.form.length === 0));
      console.log(
        "P14_LIFECYCLE=" +
          JSON.stringify({
            mode: lifecycle,
            images: [first, second, first],
            builds: [original.artifactId, upgraded.artifactId],
            migration: "9999_v3_probe",
            publicReads: reads,
            postSurvived: true,
            newerDatabaseWarning: true,
            staleWrites: 0,
          }),
      );
      return;
    }
    await page.goto(base + "/setup");
    await ready(page, firstIdentity);
    // Hold polling off until submit to exercise the gap between two polls.
    await page.route("**/api/settings", (route) => route.abort());
    await fill(page, true);
    const current = await replace(second);
    const secondIdentity = current.artifactId + ":" + current.architecture;
    assert.equal(current.sourceTreeHash, original.sourceTreeHash);
    assert.notEqual(current.artifactId, original.artifactId);
    await stale(page, "Create board", secondIdentity);
    // Simulate an action already in flight at the boundary. The receiver
    // must independently refuse the old build even with a valid setup code.
    await fill(page, true);
    await page.locator("form").evaluate((form, oldBuild) => {
      form.addEventListener("formdata", (event) => {
        (event as FormDataEvent).formData.set("buildIdentity", oldBuild);
      });
    }, firstIdentity);
    await page.getByRole("button", { name: "Create board" }).click();
    await reload(page, secondIdentity);
    assert.equal(traces[1].form.length, 1);
    await submitSetup(page, base, setup);
    assert.deepEqual(traces[1].form, [1, 0]);
    for (let i = 0; i < 2; i++) {
      const reply = await page.request.get(base + "/admin/activity", {
        headers: { RSC: "1" },
      });
      assert.equal(reply.status(), 200);
      assert.match(reply.headers()["content-type"], /text\/x-component/);
    }
    assert(traces[1].rsc.length >= 2);
    const recover = await browser.newPage();
    await recover.goto(base + "/recover");
    await ready(recover, secondIdentity);
    await recover.route("**/api/settings", (route) => route.abort());
    await fill(recover, false);
    const drawer = await browser.newPage();
    const src = base + "/?embed=drawer&mode=light";
    const widget = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        '<iframe width="540" height="700" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" src="' +
          src +
          '"></iframe>',
      );
    });
    widget.listen(0, "127.0.0.1");
    await once(widget, "listening");
    try {
      const host = widget.address();
      assert(host && typeof host === "object");
      await drawer.goto("http://127.0.0.1:" + host.port + "/");
    } finally {
      widget.close();
    }
    const frame = await eventually(
      async () => drawer.frames().find((f) => f.url().startsWith(base)),
      Boolean,
      15000,
    );
    assert(frame, "Expected the board inside the cross-origin drawer");
    await frame
      .getByRole("textbox", { name: "Your feedback", exact: true })
      .waitFor();
    assert.deepEqual(await replace(first), original);
    await stale(recover, "Confirm recovery", firstIdentity);
    await drawer.bringToFront();
    await frame.evaluate(() => window.dispatchEvent(new Event("focus")));
    await reloadDocument(drawer, frame, src, async () => {
      await frame
        .getByRole("textbox", { name: "Your feedback", exact: true })
        .waitFor();
      await poll(drawer, frame, firstIdentity);
    });
    assert.equal(frame.url(), src);
    await recoverForm(recover, base, recovery, email, newPassword);
    await storageClean(recover);
    assert.equal(traces[2].form.length, 1);
    for (const trace of traces) {
      for (const paths of Object.values(trace)) {
        paths.forEach((value, i) => {
          if (i) assert.notEqual(value, paths[i - 1]);
        });
      }
    }
    console.log(
      "P13_CUTOVER=" +
        JSON.stringify({
          images: [first, second],
          builds: [original.artifactId, current.artifactId],
          alternated: traces.map((t) => ({
            actions: t.form,
            rsc: t.rsc.length,
          })),
          setup: true,
          recovery: true,
          staleRequests: 0,
          lateActionRejected: true,
          drawerQueryRetained: true,
        }),
    );
  } finally {
    await browser.close();
    proxy.closeAllConnections();
    proxy.close();
    for (const name of [...owned].reverse())
      await docker("rm", "-f", "--volumes", name);
    if (created) await docker("network", "rm", network);
  }
}
void checkCutover().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
