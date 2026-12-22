// Render the public 2.x client without giving the browser network access.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { build } from "vite";
import { checkArchive, legacyIntegrity } from "./check-widget-release.mjs";
import { legacyArchives } from "./retirement-inventory.mjs";

const host = "https://fixture.invalid";
const id = "11111111-2222-4333-8444-555555555555";
const board = "https://" + id + ".feedbackland.com";
const endpoint = "https://api.feedbackland.com/api/feedback/create";

// Both parking and migration exercise the same historical wire format.
export function legacySubmission(description) {
  return { orgId: id, description };
}

async function consumer(input, integrity, minor, root = undefined) {
  checkArchive(input, integrity);
  // 2.0 took children, 2.1–2.5 a React element, later clients a label.
  const trigger =
    minor === 0
      ? 'children:"Feedback"'
      : minor <= 5
        ? 'buttonElement:React.createElement("button",null,"Feedback")'
        : 'text:"Feedback"';
  // Load a single pinned browser module. No package scripts, extraction onto
  // disk or dependency resolution through the old package.
  const source = execFileSync(
    "tar",
    ["-xzOf", "-", "package/dist/feedbackland-react.js"],
    { input, encoding: "utf8" },
  );
  const { output } = await build({
    configFile: false,
    envDir: false,
    logLevel: "error",
    plugins: [
      {
        name: "legacy-consumer",
        resolveId: (name) =>
          ["legacy-entry", "legacy-module"].includes(name) ? "\0" + name : null,
        load(name) {
          if (name === "\0legacy-module") return source;
          if (name === "\0legacy-entry")
            return `
            import React from "react";
            import {createRoot} from "react-dom/client";
            import {FeedbackButton} from "legacy-module";
            createRoot(document.querySelector("main")).render(React.createElement(FeedbackButton, {
              ${trigger}, platformId: "${id}", widget: location.pathname.slice(1),
              ${root ? "url: " + JSON.stringify(root) : ""}
            }));
          `;
        },
      },
    ],
    build: { write: false, rollupOptions: { input: "legacy-entry" } },
  });
  assert.equal(output.length, 1);
  assert.equal(output[0].type, "chunk");
  return output[0].code;
}

// Only 2.11+ can use the self-hosted drawer with its explicit root origin.
// Check the complete pre-3 inventory before fetching any of those archives.
export async function* migrationClients(origin) {
  assert.match(origin, /^https:\/\/board\.example\.test:\d+$/);
  for (const { version, integrity, bytes } of legacyArchives(undefined, {
    rootUrlOnly: true,
  })) {
    const js = await consumer(
      bytes,
      integrity,
      Number(version.split(".")[1]),
      origin,
    );
    yield { version, js };
  }
}

export async function legacyWidget(browser, port, archive) {
  await checkClient([browser], port, {
    version: "2.12.1",
    integrity: legacyIntegrity,
    bytes: readFileSync(archive),
  });
}

export async function allLegacyWidgets(browsers, port, releasedIntegrity) {
  for (const client of legacyArchives(releasedIntegrity))
    await checkClient(browsers, port, client);
}

async function checkClient(browsers, port, { version, integrity, bytes }) {
  const minor = Number(version.split(".")[1]);
  const js = await consumer(bytes, integrity, minor);
  // Give every engine the same bundle from the same verified archive.
  const failures = [];
  for (const browser of browsers) {
    const engine = browser.browserType().name();
    try {
      await checkInBrowser(browser, port, js, minor);
    } catch (error) {
      failures.push(
        new Error(engine + " failed feedbackland-react@" + version, {
          cause: error,
        }),
      );
      continue;
    }
    console.log(
      "PASS offline feedbackland-react@" +
        version +
        " drawer and popover HTTP 410",
      engine,
      browser.version(),
    );
  }
  if (failures.length)
    throw new AggregateError(failures, "Legacy widget failure");
}

async function checkInBrowser(browser, port, js, minor) {
  const handshake = minor >= 11;
  const context = await browser.newContext({
    serviceWorkers: "block",
    // Firefox rejects navigation before route fulfillment in offline mode.
    // No route continues to the network. Any proxy fallback terminates on
    // the local parking process, which refuses CONNECT and never forwards.
    proxy: { server: "http://127.0.0.1:" + port },
    offline: browser.browserType().name() === "chromium",
  });
  const unexpected = [],
    posts = [],
    errors = [];
  const drawer = Promise.withResolvers();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    page.on("pageerror", (e) => unexpected.push(e.message));
    page.on("console", (event) => {
      if (
        event
          .text()
          .includes("[feedbackland-react] feedback submission failed:")
      )
        errors.push(event);
    });
    await page.addInitScript((origin) => {
      addEventListener("message", (event) => {
        if (
          event.origin === origin &&
          event.source === document.querySelector("iframe")?.contentWindow &&
          event.data?.type === "feedbackland:ready"
        )
          document.title = "Received readiness";
      });
    }, board);
    await context.route("**/*", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin === host) {
        if (["/drawer", "/popover"].includes(url.pathname))
          return route.fulfill({
            contentType: "text/html",
            body: '<main></main><script type="module" src="/app.js"></script>',
          });
        if (url.pathname === "/app.js")
          return route.fulfill({ contentType: "text/javascript", body: js });
      }
      if (
        (url.origin === board &&
          req.method() === "GET" &&
          url.pathname === "/" &&
          (handshake
            ? url.searchParams.get("embed") === "drawer"
            : url.searchParams.get("mode") === "light")) ||
        (url.href === endpoint && ["POST", "OPTIONS"].includes(req.method()))
      ) {
        if (url.origin === board) await drawer.promise;
        // Only the local parking service receives the synthetic request.
        const response = await fetch(
          "http://127.0.0.1:" + port + url.pathname + url.search,
          {
            method: req.method(),
            body: req.postData(),
            redirect: "error",
            headers: {
              "content-type": req.headers()["content-type"] ?? "text/plain",
              origin: host,
            },
          },
        );
        if (req.method() === "POST")
          posts.push([req.postDataJSON(), response.status]);
        return route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: await response.text(),
        });
      }
      unexpected.push(url.origin);
      return route.abort();
    });
    const trigger = page.getByRole("button", { name: "Feedback", exact: true });
    // The eager iframe in 2.7 can hold the parent load event until the
    // response we deliberately delay below. Wait for the host DOM to click,
    // then require both window load and readiness after releasing the iframe.
    await page.goto(host + "/drawer", { waitUntil: "domcontentloaded" });
    await trigger.click();
    const loading = page.locator("iframe + [aria-hidden=true]");
    if (handshake) await loading.waitFor({ state: "visible" });
    drawer.resolve();
    await page.waitForLoadState("load");
    await page.waitForFunction(() => document.title === "Received readiness");
    await page
      .frameLocator("iframe")
      .getByRole("heading", { name: /service has ended/ })
      .waitFor();
    if (handshake) await loading.waitFor({ state: "detached" });
    // Earlier drawers use iframe load or have no overlay. In every version
    // the visitor must actually be able to reach the page after it loads.
    await page.waitForFunction(() => {
      const frame = document.querySelector("iframe");
      if (!frame) return false;
      const rect = frame.getBoundingClientRect();
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + Math.min(100, rect.height / 2),
        ) === frame
      );
    });
    assert.equal(await page.getByRole("alert").count(), 0);
    await page.goto(host + "/popover");
    await trigger.click();
    await page.locator("textarea").fill("Synthetic retirement test");
    await page
      .getByRole("button", { name: /^(Send|Submit feedback)$/ })
      .click();
    const failure = page.getByText("Your feedback could not be sent.", {
      exact: false,
    });
    await failure.waitFor();
    // Older clients can display the message for one frame and then erase it.
    // Observe the state beyond their 100 ms opening timer.
    await page.evaluate(
      () => new Promise((resolve) => window.setTimeout(resolve, 150)),
    );
    assert(await failure.isVisible(), "2.x lost the retirement message");
    assert.equal(await page.locator("textarea").count(), 0);
    assert.deepEqual(posts, [
      [legacySubmission("Synthetic retirement test"), 410],
    ]);
    // 2.8 introduced the console diagnostic. Firefox renders the second
    // argument as just "Error". Inspect the original object in its realm.
    assert.equal(errors.length, minor >= 8 ? 1 : 0);
    for (const event of errors) {
      assert.equal(event.type(), "error");
      const [prefix, cause] = event.args();
      assert.equal(
        await prefix.jsonValue(),
        "[feedbackland-react] feedback submission failed:",
      );
      assert.equal(
        await cause.evaluate((error) =>
          error instanceof Error ? error.message : null,
        ),
        "HTTP error! status: 410",
      );
    }
    assert.deepEqual(unexpected, []);
  } finally {
    drawer.resolve();
    await context.close();
  }
}
