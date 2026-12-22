// Run with node --import tsx after building the workspace. Exercise real installs
// outside the repository so workspace hoisting cannot hide broken peer ranges.
import assert from "node:assert/strict";
import {
  appendFile,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { chromium, firefox, webkit } from "playwright";
import { command } from "../scripts/e2e/run.ts";
import { checkArchive, checkV5Receipt } from "./check-widget-release.mjs";
import { packedWidgetEntry } from "../scripts/e2e/packed-widget.ts";
import { resolveBoardUrls } from "../feedbackland-react/src/lib/resolve-board-urls.ts";

for (const host of ["localhost", "board.localhost", "127.0.0.1", "[::1]"])
  assert.equal(
    resolveBoardUrls("http://" + host + ":3000", "https:").boardUrl,
    "http://" + host + ":3000",
  );
for (const invalid of [
  "https://",
  "javascript:void(0)",
  "//host",
  "http://localhost.example",
  "https://user@board.example",
  "https://board.example\\other",
])
  assert(resolveBoardUrls(invalid, "https:").error);

const root = await mkdtemp(join(tmpdir(), "widget-consumer-"));
const host = "https://host.example";
const board = "https://board.test";
try {
  const packed = await packedWidgetEntry(root);
  const pkg = join(root, "packed-widget");
  const archives = (await readdir(pkg)).filter((n) => n.endsWith(".tgz"));
  assert.equal(archives.length, 1);
  const archive = join(pkg, archives[0]);
  // Rehearse the same tarball invocation as the protected job. No network,
  // scripts, OIDC token or user npm settings are needed for this check.
  const dryRun = JSON.parse(
    await command(
      "npm",
      [
        "publish",
        "./" + archives[0],
        "--dry-run",
        "--offline",
        "--access=public",
        "--provenance",
        "--ignore-scripts",
        "--json",
        "--loglevel=error",
      ],
      {
        cwd: pkg,
        env: {
          HOME: root,
          NPM_CONFIG_CACHE: join(root, "cache"),
          NPM_CONFIG_USERCONFIG: join(root, "empty.npmrc"),
        },
      },
    ),
  );
  const { version } = JSON.parse(
    await readFile("feedbackland-react/package.json", "utf8"),
  );
  const record = dryRun["feedbackland-react"] ?? dryRun;
  assert.equal(record.id, "feedbackland-react@" + version);
  assert.equal(record.filename, archives[0]);
  assert.equal(record.integrity, packed.integrity);
  checkArchive(await readFile(archive), record.integrity);
  if (process.argv[2] === "--release" && process.env.GITHUB_ACTIONS === "true")
    checkV5Receipt(record.integrity, process.env.WIDGET_V5_DIGEST);
  console.log(
    "PASS offline npm publish rehearsal",
    record.id,
    record.integrity,
  );
  const consumers = [];
  for (const version of ["17.0.2", "18.3.1", "19.2.8"]) {
    const dir = join(root, version);
    await mkdir(dir);
    await writeFile(
      join(dir, "package.json"),
      '{"private":true,"type":"module"}',
    );
    await command(
      "npm",
      [
        "install",
        "--no-audit",
        "--no-fund",
        "--ignore-scripts",
        "--legacy-peer-deps=false",
        archive,
        "react@" + version,
        "react-dom@" + version,
        "@types/react@" +
          { 17: "17.0.90", 18: "18.3.27", 19: "19.2.18" }[
            version.split(".")[0]
          ],
      ],
      {
        cwd: dir,
        env: {
          HTTPS_PROXY: process.env.HTTPS_PROXY,
          NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS,
        },
      },
    );
    await writeFile(
      join(dir, "index.html"),
      '<div id="app" style="margin:100px auto;width:10rem"></div><script type="module" src="/main.js"></script>',
    );
    await writeFile(
      join(dir, "main.js"),
      [
        'import React from "react";',
        'import { FeedbackButton } from "feedbackland-react";',
        "const props=Object.fromEntries(new URLSearchParams(location.search));",
        "const widget=React.createElement(FeedbackButton,props);",
        'const root=document.querySelector("#app");',
        'window.serverTrigger=root.querySelector("button");',
        ...(version.startsWith("17.")
          ? [
              'import ReactDOM from "react-dom";',
              "if(window.serverTrigger) ReactDOM.hydrate(widget,root);",
              "else ReactDOM.render(widget,root);",
            ]
          : [
              'import {createRoot,hydrateRoot} from "react-dom/client";',
              "if(window.serverTrigger) hydrateRoot(root,widget,{",
              "  onRecoverableError(){window.hydrationFailed=true}",
              "});",
              "else createRoot(root).render(widget);",
            ]),
      ].join("\n"),
    );
    await writeFile(
      join(dir, "consumer.tsx"),
      [
        'import { FeedbackButton, type FeedbackButtonProps } from "feedbackland-react";',
        'const valid=<FeedbackButton url="https://board.test" />;',
        'const custom:FeedbackButtonProps={url:"https://board.test",asChild:true,children:<button>Open</button>};',
        "// @ts-expect-error a URL is mandatory",
        'const missing=<FeedbackButton widget="popover" />;',
        "// @ts-expect-error asChild requires a trigger",
        'const child=<FeedbackButton asChild url="https://board.test" />;',
      ].join("\n"),
    );
    for (const [moduleKind, resolution] of [
      ["esnext", "bundler"],
      ["nodenext", "nodenext"],
    ]) {
      await command(
        process.execPath,
        [
          join(process.cwd(), "node_modules/typescript/bin/tsc"),
          "--strict",
          "--noEmit",
          "--jsx",
          "react-jsx",
          "--target",
          "es2022",
          "--module",
          moduleKind,
          "--moduleResolution",
          resolution,
          "consumer.tsx",
        ],
        { cwd: dir },
      );
    }
    await build({
      root: dir,
      configFile: false,
      envDir: false,
      logLevel: "error",
    });
    // Render with the consumer's own React and the installed tarball. The
    // browser must attach to this trigger without discarding server markup.
    const drawer = { url: board + "/unused?private=1#test" };
    const popover = { widget: "popover", url: board + "/posts" };
    const shell = await readFile(join(dir, "dist/index.html"), "utf8");
    const render = async (props) => {
      const markup = await command(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          [
            'import React from "react";',
            'import {createRequire} from "node:module";',
            'const {renderToString}=createRequire(import.meta.url)("react-dom/server");',
            'import {FeedbackButton} from "feedbackland-react";',
            "const props=JSON.parse(process.argv[1]);",
            "process.stdout.write(renderToString(React.createElement(FeedbackButton,props)));",
          ].join("\n"),
          JSON.stringify(props),
        ],
        { cwd: dir, env: { NODE_ENV: "production" } },
      );
      assert.match(markup, /<button\b/);
      assert(!markup.includes("<iframe"));
      const rendered = shell.replace(
        /<div id="app"[^>]*>/,
        (tag) => tag + markup,
      );
      assert.notEqual(rendered, shell);
      return rendered;
    };
    const drawerPage = await render(drawer);
    const popoverPage = await render(popover);
    consumers.push({ version, dir, drawer, popover, drawerPage, popoverPage });
  }

  // Every engine hydrates the same server HTML and bundle. Install each
  // consumer just once and keep only one browser process open at a time.
  const engines =
    process.argv[2] === "--all-browsers"
      ? [chromium, firefox, webkit]
      : [chromium];
  const failures = [];
  for (const engine of engines) {
    const browser = await engine.launch();
    try {
      for (const consumer of consumers) {
        const label = [
          engine.name(),
          browser.version(),
          "React",
          consumer.version,
        ].join(" ");
        console.log("Testing", label);
        const page = await browser.newPage();
        try {
          await exerciseBrowser(page, consumer);
          console.log("PASS packed browser", label);
        } catch (error) {
          console.error("FAIL packed browser", label, error);
          failures.push(label);
        } finally {
          await page.close();
        }
      }
    } finally {
      await browser.close();
    }
  }
  assert.deepEqual(failures, [], "Packed widget browser failures");
  const tested = await readFile(archive);
  checkArchive(tested, record.integrity);
  if (process.argv[2] === "--release") {
    const output = process.env.WIDGET_OUTPUT_DIR ?? ".";
    assert(output === "." || output === "/tmp/verified-widget");
    await writeFile(join(output, "verified-widget.tgz"), tested, {
      flag: "wx",
    });
  }
  if (process.env.GITHUB_OUTPUT)
    await appendFile(
      process.env.GITHUB_OUTPUT,
      "integrity=" + record.integrity + "\n",
    );
} finally {
  await rm(root, { force: true, recursive: true });
}

async function exerciseBrowser(
  page,
  { version, dir, drawer, popover, drawerPage, popoverPage },
) {
  page.setDefaultTimeout(6000);
  const foreign = "https://elsewhere.test";
  const errors = [],
    sent = [],
    frames = [];
  let holdReply;
  let step = "configuration";
  page.on("pageerror", (err) => errors.push([step, err.message]));
  const postId = "9ac8a193-6e8d-4c54-9822-56858b607661";
  const uncertain = /Check the board before resubmitting/;
  const replies = [
    [
      429,
      { code: "DAILY_LIMIT", resetsAt: "2030-01-02T03:04:05Z" },
      /paused until .*local time/,
    ],
    [429, {}, /Too many submissions/],
    [400, {}, /could not be sent/],
    [503, {}, uncertain],
    [200, "<h1>Loading board…</h1>", uncertain],
    [202, { id: postId }, uncertain],
    [204, "", uncertain],
    [201, "{", uncertain],
    [201, {}, uncertain],
    [201, { id: "not-a-post" }, uncertain],
    [201, { id: postId }, /Feedback received/],
  ];
  await page.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin === host && url.pathname === "/hydrate")
      return route.fulfill({
        contentType: "text/html",
        body:
          url.searchParams.get("widget") === "popover"
            ? popoverPage
            : drawerPage,
      });
    if (
      url.origin === host &&
      (url.pathname === "/" || /^\/assets\/[\w-]+\.js$/.test(url.pathname))
    )
      return route.fulfill({
        path: join(
          dir,
          "dist",
          url.pathname === "/" ? "index.html" : url.pathname,
        ),
      });
    if (url.href === board + "/peer" || url.href === foreign + "/redirected")
      return route.fulfill({
        contentType: "text/html",
        body: '<script>parent.postMessage({type:"feedbackland:ready"},"*")</script>',
      });
    if (url.origin === board && url.pathname === "/") {
      frames.push(url);
      return route.fulfill({
        contentType: "text/html",
        body: '<script>parent.postMessage({type:"feedbackland:loading"},"*")</script><p>Board loaded</p><input aria-label="Board input">',
      });
    }
    if (url.href === board + "/api/feedback/create") {
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      };
      if (req.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      const hold = holdReply;
      const [status, json] = replies[sent.length] ?? [500, {}];
      sent.push([
        req.method(),
        req.postDataJSON(),
        (await req.allHeaders()).cookie,
        req.headers().referer,
      ]);
      if (hold) await hold;
      if (typeof json === "string")
        return route.fulfill({
          status,
          headers,
          body: json,
          contentType: status === 200 ? "text/html" : "application/json",
        });
      return route.fulfill({ status, headers, json });
    }
    errors.push("Unexpected request " + url.origin);
    return route.abort();
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const open = async (props) => {
    await page.goto(host + "/?" + new URLSearchParams(props));
    await button("Feedback")
      .click()
      .catch((err) => {
        assert.deepEqual(errors, []);
        throw err;
      });
  };
  for (const widget of ["popover", "drawer"]) {
    for (const props of [
      {},
      { url: "http://board.test" },
      { url: "https://user@board.test" },
    ]) {
      await open({ widget, ...props });
      await page.getByText("Feedback widget misconfigured").first().waitFor();
      assert.equal(await page.locator("iframe,textarea").count(), 0);
    }
  }
  assert.equal(frames.length + sent.length, 0);
  step = "drawer hydration";
  await page.goto(host + "/hydrate?" + new URLSearchParams(drawer));
  await page.locator("iframe").waitFor({ state: "attached" });
  const checkHydration = async () => {
    assert(
      await page.evaluate(
        () =>
          !window.hydrationFailed &&
          window.serverTrigger === document.querySelector("#app button"),
      ),
      "Hydration discarded the server-rendered trigger",
    );
  };
  await checkHydration();
  step = "keyboard open";
  const close = button("Close feedback panel");
  const checkFocus = async (target) => {
    await target.waitFor();
    await page.waitForFunction(
      (element) => document.activeElement === element,
      await target.elementHandle(),
    );
  };
  await button("Feedback").press("Enter");
  await checkFocus(close);
  // The host outside the dialog stays isolated, even though the board
  // manages its own focus and may be on another origin.
  await page.evaluate(() => window.serverTrigger.focus());
  await page.waitForFunction(() =>
    Boolean(document.activeElement?.closest('[role="dialog"]')),
  );
  const frame = page.frameLocator("iframe");
  await frame.getByText("Board loaded").waitFor();
  // The field's coordinates are stable inside its own document even while
  // the dialog is still moving in the host. Finish that slide before clicking.
  await page
    .getByRole("dialog", { name: "Share your feedback" })
    .evaluate(async (dialog) => {
      await Promise.all(
        dialog.getAnimations().map((animation) => animation.finished),
      );
    });
  assert.equal(frames.length, 1);
  assert.deepEqual([...frames[0].searchParams.keys()].sort(), [
    "embed",
    "mode",
  ]);
  assert.equal(frames[0].searchParams.get("embed"), "drawer");
  const skeleton = page.locator("iframe + div");
  await skeleton.waitFor();
  step = "readiness";
  // Use native message delivery. A same-origin sibling must not unlock the
  // panel, nor may the board frame after it navigates to another origin.
  await page.evaluate((src) => {
    window.panel = document.querySelector("iframe");
    window.readySignals = [];
    window.addEventListener("message", (event) => {
      if (event.data?.type === "feedbackland:ready")
        window.readySignals.push([
          event.origin,
          event.source === window.panel.contentWindow,
          event.isTrusted,
        ]);
    });
    const peer = document.createElement("iframe");
    peer.id = "peer";
    peer.hidden = true;
    peer.src = src;
    document.body.appendChild(peer);
  }, board + "/peer");
  const expected = [];
  const received = async (origin, current) => {
    expected.push([origin, current, true]);
    await page.waitForFunction(
      (n) => window.readySignals.length >= n,
      expected.length,
    );
    assert.deepEqual(
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(window.readySignals)),
            ),
          ),
      ),
      expected,
    );
  };
  await received(board, false);
  assert(await skeleton.isVisible());
  await page.locator("#peer").evaluate((peer) => peer.remove());
  const navigate = (src) =>
    page.locator("iframe").evaluate((iframe, url) => {
      iframe.src = url;
    }, src);
  await navigate(foreign + "/redirected");
  await received(foreign, true);
  assert(await skeleton.isVisible());
  await navigate(frames[0].href);
  await frame.getByText("Board loaded").waitFor();
  assert.deepEqual(
    frames.map((url) => url.href),
    [frames[0].href, frames[0].href],
  );
  assert(await skeleton.isVisible());
  await frame
    .getByText("Board loaded")
    .evaluate(() => parent.postMessage({ type: "feedbackland:ready" }, "*"));
  await received(board, true);
  await skeleton.waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  step = "board interaction";
  const input = frame.getByRole("textbox", { name: "Board input" });
  // Keep the focus trace confined to the synthetic board and omit all text.
  await input.evaluate(() => {
    window.focusEvents = [];
    for (const type of ["pointerdown", "click", "focusin", "focusout"])
      document.addEventListener(type, (event) => {
        window.focusEvents.push([
          type,
          event.target.tagName,
          event.clientX,
          event.clientY,
        ]);
      });
  });
  await input.click();
  await checkFocus(page.locator("iframe"));
  const state = await input.evaluate(async (field) => {
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    const { x, y, width, height } = field.getBoundingClientRect();
    return {
      focused: document.activeElement === field,
      active: document.activeElement?.tagName,
      documentFocused: document.hasFocus(),
      field: [x, y, width, height],
      events: window.focusEvents,
    };
  });
  assert(state.focused, "Board input lost focus " + JSON.stringify(state));
  await page.keyboard.type("Draft");
  assert.equal(await input.inputValue(), "Draft");
  assert.deepEqual(errors, []);
  // A visible button can be clipped by its parent. Require an actual
  // pointer click on both sides of the layout breakpoint.
  step = "pointer close";
  await close.click();
  await page.locator("iframe").waitFor({ state: "hidden" });
  await checkFocus(button("Feedback"));
  step = "mobile reopen";
  await page.setViewportSize({ width: 390, height: 820 });
  await button("Feedback").click();
  await checkFocus(close);
  await frame.getByText("Board loaded").waitFor();
  assert.equal(await input.inputValue(), "Draft");
  await close.click();
  await page.locator("iframe").waitFor({ state: "hidden" });
  step = "keyboard close";
  await button("Feedback").press("Enter");
  await checkFocus(close);
  await page.keyboard.press("Escape");
  await page.locator("iframe").waitFor({ state: "hidden" });
  await checkFocus(button("Feedback"));
  assert.deepEqual(errors, []);
  assert.equal(frames.length, 2, "Reopening unexpectedly reloaded the board");
  assert(
    await page.evaluate(
      () => window.panel === document.querySelector("iframe"),
    ),
  );
  await checkHydration();
  await page.setViewportSize({ width: 1280, height: 720 });
  console.log(
    "PASS types, hydration and drawer close at both widths on React " + version,
  );
  step = "popover";
  await page.context().addCookies([
    {
      url: board,
      name: "test",
      value: "private",
      secure: true,
      sameSite: "None",
    },
  ]);
  // Start from real SSR markup at each width. On a phone the responsive
  // renderer replaces the desktop trigger after hydration.
  const hydratePopover = async (width, slot) => {
    await page.setViewportSize({ width, height: 820 });
    await page.goto(host + "/hydrate?" + new URLSearchParams(popover));
    await page
      .locator('#app button[data-slot="' + slot + '-trigger"]')
      .waitFor();
    await button("Feedback").click();
    await page.locator("textarea").waitFor();
    assert.equal(await page.evaluate(() => !!window.hydrationFailed), false);
  };
  await hydratePopover(390, "drawer");
  await page.locator("textarea").fill("Keep my draft");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator('#app button[data-slot="popover-trigger"]').waitFor();
  assert.equal(await page.locator("textarea").inputValue(), "Keep my draft");
  await hydratePopover(1280, "popover");
  await checkHydration();
  console.log(
    "PASS popover SSR, mobile hydration and draft after resize on React " +
      version,
  );
  // Exercise the standalone client mount as well as both hydrated forms.
  await open(popover);
  const field = page.locator("textarea");
  const send = button("Submit feedback");
  await send.click();
  await page.getByText("Feedback cannot be empty.").waitFor();
  assert.equal(sent.length, 0);
  assert(await field.isEditable());
  const draft = "Add <Button> support & preserve &copy;\nLine two ✓";
  const encoded =
    "Add &lt;Button&gt; support &amp; preserve &amp;copy;<br>Line two ✓";
  for (const [index, [status, , copy]] of replies.entries()) {
    const success = index === replies.length - 1;
    step = "popover submission " + index;
    await field.fill(draft);
    const reply = Promise.withResolvers();
    holdReply = reply.promise;
    let request;
    try {
      // Re-enter the form before an async submission finishes, including
      // the requestSubmit path that doesn't require an enabled button.
      [request] = await Promise.all([
        page.waitForRequest(
          (req) =>
            req.method() === "POST" &&
            req.url() === board + "/api/feedback/create",
        ),
        index === 0 || success
          ? send.evaluate((button) => {
              const form = button.form;
              button.click();
              form.requestSubmit();
            })
          : send.click(),
      ]);
      await page.locator("textarea[readonly]").waitFor();
      if (index === 0) {
        await page.keyboard.press("Escape");
        await field.waitFor({ state: "hidden" });
        await button("Feedback").click();
        await field.waitFor();
      }
      if (success) {
        await page.setViewportSize({ width: 390, height: 820 });
        await page.locator('#app button[data-slot="drawer-trigger"]').waitFor();
        await field.waitFor();
      }
      assert.equal(await field.isEditable(), false);
      assert.equal(await field.inputValue(), draft);
      assert(await button("Sending feedback").isDisabled());
      await field.evaluate((field) => field.form.requestSubmit());
      if (status === 503) {
        await page.keyboard.press("Escape");
        await field.waitFor({ state: "hidden" });
      }
    } finally {
      holdReply = undefined;
      reply.resolve();
    }
    if (status === 503) {
      const response = await request.response();
      assert.equal(response.status(), status);
      await response.finished();
      await button("Feedback").click();
    }
    await page.getByText(copy).first().waitFor();
    assert.equal(sent.length, index + 1);
    if (!success) {
      assert.equal(await page.getByText(/Feedback received/).count(), 0);
      await button("Back to feedback").click();
      assert.equal(await field.inputValue(), draft);
      assert(await field.isEditable());
      assert(await send.isEnabled());
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator('#app button[data-slot="popover-trigger"]').waitFor();
  await page.getByText(/Feedback received/).waitFor();
  await page.keyboard.press("Escape");
  await page.getByText(/Feedback received/).waitFor({ state: "hidden" });
  await button("Feedback").click();
  assert.equal(await field.inputValue(), "");
  assert(await field.isEditable());
  assert.deepEqual(
    sent,
    replies.map(() => ["POST", { description: encoded }, undefined, undefined]),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS single popover submission and pending draft on React " + version,
  );
  console.log(
    "PASS literal feedback and confirmed creation on React " + version,
  );
  console.log("PASS packed HTTPS widget on React " + version);
}
