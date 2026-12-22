import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { chromium } from "playwright";
import { allLegacyWidgets, legacyWidget } from "./legacy-widget.mjs";
import { v5Receipt } from "./check-widget-release.mjs";
import { parking } from "../deploy/retirement/parking/server.mjs";

const [mode, releasedIntegrity, ...extra] = process.argv.slice(2);
assert(!extra.length);
if (mode === "--retired") v5Receipt(releasedIntegrity);
else assert(releasedIntegrity === undefined);

const server = createServer((req, res) => {
  if (req.url === "/fixture") {
    res.setHeader("content-type", "text/html");
    res.end(
      '<script>window.addEventListener("message",e=>{if(e.source===document.querySelector("iframe").contentWindow)document.title=e.data.type})</script><iframe sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" src="http://127.0.0.1:' +
        server.address().port +
        '/legacy?embed=drawer"></iframe>',
    );
  } else parking(req, res);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
let browser;
try {
  const port = server.address().port;
  const api = (method, path) =>
    new Promise((resolve, reject) => {
      const call = request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: {
            Host: "API.feedbackland.com",
            Origin: "https://widget.example",
            "Content-Type": "application/json",
          },
        },
        (r) => {
          let body = "";
          r.on("data", (chunk) => (body += chunk)).on("end", () =>
            resolve({ status: r.statusCode, headers: r.headers, body }),
          );
        },
      );
      call.on("error", reject);
      call.end(method === "POST" ? '{"description":"fixture"}' : undefined);
    });
  for (const [method, path] of [
    ["OPTIONS", "/api/feedback/create"],
    ["POST", "/api/feedback/create"],
    ["POST", "/api/feedback/create/?from=popover"],
    ["GET", "/"],
  ]) {
    const started = performance.now();
    const { status, headers, body } = await api(method, path);
    if (method === "POST")
      assert(performance.now() - started >= 100, "410 preceded the 2.x reset");
    assert.equal(status, method === "OPTIONS" ? 204 : 410);
    assert.equal(headers["access-control-allow-origin"], "*");
    assert.equal(headers["access-control-allow-methods"], "POST, OPTIONS");
    assert.equal(headers["access-control-allow-headers"], "Content-Type");
    assert(
      !headers["access-control-allow-credentials"] && !headers["set-cookie"],
    );
    if (status === 410)
      assert.deepEqual(JSON.parse(body), { error: "HOSTED_SERVICE_RETIRED" });
  }
  browser = await chromium.launch();
  const page = await browser.newPage();
  const unexpected = [];
  page.on("request", (r) => {
    if (!["127.0.0.1", "localhost"].includes(new URL(r.url()).hostname))
      unexpected.push(r.url());
  });
  await page.goto("http://localhost:" + port + "/fixture");
  await page.waitForFunction(() => document.title === "feedbackland:ready");
  const frame = page.frameLocator("iframe");
  await frame.getByRole("heading", { name: /service has ended/ }).waitFor();
  assert.equal(
    await frame.getByRole("link").getAttribute("href"),
    "https://github.com/feedbackland/feedbackland",
  );
  const code = await page.evaluate(
    async (url) =>
      (
        await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
      ).status,
    "http://127.0.0.1:" + port + "/api/feedback/create",
  );
  assert.equal(code, 410);
  assert.deepEqual(unexpected, []);
  console.log(
    "PASS local legacy drawer readiness and readable cross-origin HTTP 410",
  );
  if (mode === "--all-2x" || mode === "--retired") {
    await allLegacyWidgets(browser, port, releasedIntegrity);
    console.log("PASS pre-3 inventory and 25 local 2.x browser checks");
    if (mode === "--retired")
      console.log(
        "PASS public npm retirement notices, 3.0.0 integrity and latest tag",
      );
  } else if (mode) await legacyWidget(browser, port, mode);
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
