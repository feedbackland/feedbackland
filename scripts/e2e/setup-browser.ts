import assert from "node:assert/strict";
import { chromium, type Frame, type Page } from "playwright";
import { eventually, toolEnvironment } from "./run";
export const fixturePassword = "Fixture-password-42";
export async function assertCurrentBuild(
  page: Page,
  frame: Frame,
  base: string,
  expected: string,
) {
  // The load event can precede hydration. Observe a real provider poll
  // from this document before typing or draining its replicas.
  const [response] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === base + "/api/settings" && response.frame() === frame,
      { timeout: 15000 },
    ),
    frame.evaluate(() =>
      window.dispatchEvent(new Event("feedbackland-settings")),
    ),
  ]);
  assert.equal(response.status(), 200);
  assert.equal((await response.json()).buildIdentity, expected);
  assert.equal(
    await frame.getByRole("button", { name: "Reload", exact: true }).count(),
    0,
    "Reload kept the old client",
  );
}

export async function submitSetup(
  page: Page,
  base: string,
  code: string,
  email = "admin@fixture.invalid",
  browserProbe = false,
  expectedBuild?: string,
) {
  const sessionUrl = base + "/api/auth/get-session";
  const ready = browserProbe
    ? await page.goto(sessionUrl)
    : await page.request.get(sessionUrl);
  assert.equal(
    ready?.status(),
    200,
    "Auth HTTP route must respond before setup",
  );
  // A streaming redirect may start a second navigation before the first
  // document's load event. Wait for the loaded setup document itself.
  await page.goto(base, { waitUntil: "commit" });
  await page.waitForURL(base + "/setup", { waitUntil: "load" });
  if (expectedBuild) {
    await assertCurrentBuild(page, page.mainFrame(), base, expectedBuild);
    assert.equal(
      await page.locator('form input[name="buildIdentity"]').inputValue(),
      expectedBuild,
    );
  }
  await page.getByLabel("Setup code", { exact: true }).fill(code);
  await page.getByLabel("Board name", { exact: true }).fill("Fixture board");
  await page.getByLabel("Your name", { exact: true }).fill("Fixture admin");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(fixturePassword);
  const [setupReply] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().startsWith(base) &&
        response.request().method() === "POST" &&
        !!response.request().headers()["next-action"],
    ),
    page.getByRole("button", { name: "Create board", exact: true }).click(),
  ]);
  const setCookies = (await setupReply.headersArray())
    .filter((header) => header.name.toLowerCase() === "set-cookie")
    .map((header) => header.value);
  assert(
    setCookies.some(
      (cookie) =>
        cookie.includes("better-auth.session_token=") &&
        /;\s*HttpOnly/i.test(cookie) &&
        /;\s*SameSite=Lax/i.test(cookie),
    ),
    "Setup response must set an HttpOnly SameSite=Lax session cookie",
  );
  await page.waitForURL(
    (url) =>
      url.pathname === "/admin/settings/ai" &&
      url.searchParams.get("welcome") === "1",
  );
  await page.getByRole("link", { name: "Skip for now" }).click();
  await page.waitForURL((url) => url.pathname === "/admin/activity", {
    timeout: 30_000,
  });
  await page.getByRole("link", { name: "Home", exact: true }).waitFor();
  const cookies = await page.context().cookies(base);
  const session = cookies.find((cookie) =>
    cookie.name.endsWith("better-auth.session_token"),
  );
  assert(
    session?.httpOnly,
    "Setup must establish the first-party session: " +
      JSON.stringify(
        cookies.map(({ name, httpOnly, sameSite, secure, domain }) => ({
          name,
          httpOnly,
          sameSite,
          secure,
          domain,
        })),
      ),
  );
  const tokenVisibleToScript = await eventually(
    () =>
      page.evaluate(() =>
        location.pathname === "/admin/activity"
          ? document.cookie.includes("session_token")
          : null,
      ),
    (value) => value !== null,
    5_000,
  );
  assert.equal(tokenVisibleToScript, false);
}
// The fresh authenticated request below provides the session details. The
// browser listener records headers synchronously, including stalled bodies.
export function setupResponseObserver(sessionUrl: string) {
  const statuses: number[] = [];
  return {
    statuses,
    observe(response: { url(): string; status(): number }) {
      if (response.url() === sessionUrl && statuses.length < 32)
        statuses.push(response.status());
    },
  };
}

/** Used by cumulative fixtures: claim through the rendered form, never SQL. */
export async function claimSetup(base: string, code: string) {
  const browser = await chromium.launch({
    env: toolEnvironment() as Record<string, string>,
  });
  try {
    const page = await browser.newPage();
    const session = setupResponseObserver(base + "/api/auth/get-session");
    page.on("response", session.observe);
    try {
      await submitSetup(page, base, code);
    } catch (error) {
      // Read session diagnostics through the context's cookie jar. The page
      // may still be navigating, and a diagnostic must preserve the failure.
      const current = await page.request
        .get(base + "/api/auth/get-session", { timeout: 5_000 })
        .then(async (response) => {
          const text = await response.text();
          const d = text ? JSON.parse(text) : null;
          return {
            status: response.status(),
            empty: !text,
            now: Date.now(),
            role: d?.user?.role,
            scope: d?.session?.scope,
            createdAt: d?.session?.createdAt,
            expiresAt: d?.session?.expiresAt,
            matching: d?.user?.id === d?.session?.userId,
          };
        })
        .catch(() => null);
      const body = await page
        .locator("body")
        .innerText({ timeout: 2_000 })
        .catch(() => "Page unavailable");
      throw new Error(
        String(error) +
          "\n" +
          JSON.stringify({
            url: page.url(),
            sessionStatuses: session.statuses,
            current,
            body,
          }),
        { cause: error },
      );
    }
  } finally {
    await browser.close();
  }
}
