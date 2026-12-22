import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { chromium, firefox, webkit } from "playwright";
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
server.on("connect", (_req, socket) => socket.destroy());
server.listen(0, "127.0.0.1");
await once(server, "listening");
const browsers = [];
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
  const full = mode === "--all-2x" || mode === "--retired";
  for (const engine of full ? [chromium, firefox, webkit] : [chromium]) {
    const browser = await engine.launch();
    browsers.push(browser);
    await checkParking(browser, port);
  }
  if (full) {
    await allLegacyWidgets(browsers, port, releasedIntegrity);
    console.log(
      "PASS pre-3 inventory and 25 local 2.x browser checks per engine",
    );
    if (mode === "--retired")
      console.log(
        "PASS public npm retirement notices, 3.0.0 integrity and latest tag",
      );
  } else if (mode) await legacyWidget(browsers[0], port, mode);
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
  server.closeAllConnections();
  server.close();
}

async function checkParking(browser, port) {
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
  const repo = "https://github.com/feedbackland/feedbackland";
  for (const [name, url] of [
    ["Get Feedbackland on GitHub", repo],
    [
      "install Feedbackland on your own server",
      repo + "/blob/feedbackland-react@3.0.0/SELFHOSTING.md#run-it-with-docker",
    ],
  ]) {
    const link = frame.getByRole("link", { name, exact: true });
    assert.equal(await link.getAttribute("href"), url);
    assert.equal(await link.getAttribute("target"), "_blank");
    assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
  }
  // Use fresh browser contexts and real sockets. A fulfilled route alone can
  // report 410 without proving that the browser permitted the preflight.
  const calls = [];
  const record = (req, res) => {
    if (req.url !== "/api/feedback/create") return;
    res.once("finish", () =>
      calls.push({
        status: res.statusCode,
        method: req.method,
        from: req.headers.origin,
        requestedMethod: req.headers["access-control-request-method"],
        headers: req.headers["access-control-request-headers"]?.toLowerCase(),
        credentials: !!(req.headers.cookie || req.headers.authorization),
      }),
    );
  };
  server.on("request", record);
  const reply = await page.evaluate(
    async (url) => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        body: "{}",
      });
      return [response.status, await response.json()];
    },
    "http://127.0.0.1:" + port + "/api/feedback/create",
  );
  server.off("request", record);
  const from = "http://localhost:" + port;
  assert.deepEqual(calls, [
    {
      method: "OPTIONS",
      status: 204,
      from,
      requestedMethod: "POST",
      headers: "content-type",
      credentials: false,
    },
    {
      method: "POST",
      status: 410,
      from,
      requestedMethod: undefined,
      headers: undefined,
      credentials: false,
    },
  ]);
  assert.deepEqual(reply, [410, { error: "HOSTED_SERVICE_RETIRED" }]);
  assert.deepEqual(unexpected, []);
  await page.context().close();
  console.log(
    "PASS local legacy drawer readiness and readable cross-origin HTTP 410",
    browser.browserType().name(),
    browser.version(),
  );
}
