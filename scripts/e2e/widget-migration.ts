// A 2.x site can move its server before upgrading the package. Run these
// published clients in fresh contexts with no access to the hosted service.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Browser } from "playwright";
import { legacySubmission, migrationClients } from "../../ci/legacy-widget.mjs";
import { signIn } from "./v3-auth";

export async function verifyWidgetMigration(
  browser: Browser,
  base: string,
  host: string,
  sql: (statement: string) => Promise<string>,
  migration: { js?: string },
) {
  assert.match(host, /^https:\/\/host\.independent\.test:\d+$/);
  const versions: string[] = [];
  for await (const { version, js } of migrationClients(base)) {
    const visitor = await browser.newContext({
      ignoreHTTPSErrors: true,
      serviceWorkers: "block",
    });
    try {
      migration.js = js;
      const posts: unknown[] = [];
      let blocked = 0,
        errors = 0;
      await visitor.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin === base) return route.continue();
        if (
          url.origin === host &&
          route.request().method() === "GET" &&
          ["/drawer", "/popover", "/legacy.js"].includes(url.pathname)
        )
          return route.continue();
        blocked++;
        return route.abort();
      });
      const page = await visitor.newPage();
      page.on("pageerror", () => {
        errors++;
      });
      const endpoint = base + "/api/feedback/create";
      page.on("request", (request) => {
        if (request.method() === "POST" && request.url() === endpoint)
          posts.push(request.postDataJSON());
      });
      await page.addInitScript((origin) => {
        addEventListener("message", (e) => {
          if (
            e.origin === origin &&
            e.source === document.querySelector("iframe")?.contentWindow &&
            e.data?.type === "feedbackland:ready"
          )
            document.title = "Received readiness";
        });
      }, base);
      const trigger = page.getByRole("button", {
        name: "Feedback",
        exact: true,
      });
      await page.goto(host + "/drawer");
      await trigger.click();
      await page.waitForFunction(() => document.title === "Received readiness");
      await page
        .locator("iframe + [aria-hidden=true]")
        .waitFor({ state: "detached" });
      const frame = page.frames().find((f) => new URL(f.url()).origin === base);
      assert(frame);
      assert.equal(new URL(frame.url()).searchParams.get("embed"), "drawer");
      await frame
        .getByRole("textbox", { name: "Your feedback", exact: true })
        .waitFor();
      const email = "visitor-" + versions.length + "@fixture.invalid";
      await signIn(frame, email, true);
      const signedIn = frame.getByText("Signed in as Fixture visitor", {
        exact: true,
      });
      await signedIn.waitFor();
      await Promise.all([
        page.waitForEvent("framenavigated", (f) => f === frame),
        frame.evaluate(() => window.location.reload()),
      ]);
      await signedIn.waitFor();
      await frame
        .getByRole("button", { name: "Sign out", exact: true })
        .click();
      await signedIn.waitFor({ state: "detached" });
      await signIn(frame, email);
      await signedIn.waitFor();

      await page.goto(host + "/popover");
      await trigger.click();
      const description = "Widget migration " + randomUUID();
      // Exercise normal entry. 2.x resets its popover 100 ms after opening.
      await page
        .locator("textarea")
        .pressSequentially(description, { delay: 8 });
      const [reply] = await Promise.all([
        page.waitForResponse(
          (r) => r.url() === endpoint && r.request().method() === "POST",
        ),
        page
          .getByRole("button", { name: "Submit feedback", exact: true })
          .click(),
      ]);
      assert.equal(reply.status(), 201);
      assert.equal(reply.headers()["access-control-allow-origin"], "*");
      await page.getByText(/Feedback received/).waitFor();
      assert.deepEqual(posts, [legacySubmission(description)]);
      assert.equal(
        await sql(
          "select count(*) from feedback where description='" +
            description +
            "'",
        ),
        "1",
      );
      assert.equal(blocked, 0);
      assert.equal(errors, 0);
      versions.push(version);
    } finally {
      delete migration.js;
      await visitor.close();
    }
  }
  assert.deepEqual(versions.sort(), ["2.11.0", "2.12.0", "2.12.1"]);
  console.log(
    "Verified widget migration, drawer reload, logout, login and one HTTP 201 post per version: " +
      versions.join(", "),
  );
}
