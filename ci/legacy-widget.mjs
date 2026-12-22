// Render the public 2.x client without giving the browser network access.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { build } from "vite";
import { checkArchive } from "./check-widget-release.mjs";

const integrity =
  "sha512-2szOtWnGigMQr3bjeDA+hGKU5JADQL5LF0Nux210cjKUmrbwMvR7Qn3J80On6pstGI9UekXCpaFwx+MGRa6wTw==";
const host = "https://fixture.invalid";
const id = "11111111-2222-4333-8444-555555555555";
const board = "https://" + id + ".feedbackland.com";
const endpoint = "https://api.feedbackland.com/api/feedback/create";

async function consumer(archive) {
  const input = readFileSync(archive);
  checkArchive(input, integrity);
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
              platformId: "${id}", widget: location.pathname.slice(1)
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

export async function legacyWidget(browser, port, archive) {
  const js = await consumer(archive);
  const context = await browser.newContext({
    serviceWorkers: "block",
    offline: true,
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
        errors.push(event.text());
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
          url.searchParams.get("embed") === "drawer") ||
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
    await page.goto(host + "/drawer");
    await trigger.click();
    const loading = page.locator("iframe + [aria-hidden=true]");
    await loading.waitFor({ state: "visible" });
    drawer.resolve();
    await page.waitForFunction(() => document.title === "Received readiness");
    await page
      .frameLocator("iframe")
      .getByRole("heading", { name: /service has ended/ })
      .waitFor();
    await loading.waitFor({ state: "detached" });
    assert.equal(await page.getByRole("alert").count(), 0);
    await page.goto(host + "/popover");
    await trigger.click();
    await page.locator("textarea").fill("Synthetic retirement test");
    await page.getByRole("button", { name: "Submit feedback" }).click();
    await page
      .getByText("Your feedback could not be sent.", { exact: false })
      .waitFor();
    assert.deepEqual(posts, [
      [{ orgId: id, description: "Synthetic retirement test" }, 410],
    ]);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /HTTP error! status: 410/);
    assert.deepEqual(unexpected, []);
    console.log(
      "PASS offline feedbackland-react@2.12.1 drawer and popover HTTP 410",
    );
  } finally {
    drawer.resolve();
    await context.close();
  }
}
