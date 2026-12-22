import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Page } from "playwright";
import { buildPlaygroundSnippet } from "../../lib/widget-snippets";

export async function widgetInstructions(page: Page, base: string) {
  const { version } = JSON.parse(await readFile("package.json", "utf8"));
  await page.goto(base + "/admin/widget");
  const code = page.locator("pre.shiki");
  await code.filter({ hasText: base }).first().waitFor();
  await code.filter({ hasText: "npm install feedbackland-react@^3" }).waitFor();
  assert.equal(
    await page
      .getByRole("link", { name: "README", exact: true })
      .getAttribute("href"),
    "https://github.com/feedbackland/feedbackland/tree/server-v" +
      version +
      "/feedbackland-react#readme",
  );
  const summary = page.getByText("Install from a checkout", { exact: true });
  const local = page.locator("details").filter({ has: summary });
  const expanded = await local.evaluate((node) => node.hasAttribute("open"));
  assert.equal(expanded, version.includes("-"));
  if (!expanded) await summary.click();
  for (const command of [
    "npm ci",
    "npm pack -w feedbackland-react",
    "npm install",
    ".tgz",
    "feedbackland-react/README.md",
  ])
    await local.getByText(command, { exact: true }).waitFor();

  const text = "Send C:\\board";
  const className = "px-2";
  await page.getByLabel("Label", { exact: true }).fill("Replaced");
  await page.getByLabel("Label", { exact: true }).fill(text);
  await page.getByLabel("Tailwind className", { exact: true }).fill(className);
  await page.getByRole("tab", { name: "Popover", exact: true }).click();
  await page.getByRole("button", { name: text, exact: true }).waitFor();
  const expected = buildPlaygroundSnippet({
    url: base,
    widget: "popover",
    text,
    className,
    size: "default",
    variant: "default",
  });
  await page.waitForFunction(
    (example) =>
      Array.from(document.querySelectorAll("pre.shiki")).some(
        (node) => node.textContent === example,
      ),
    expected,
  );
  return expected;
}

export async function verifySecureCopy(page: Page, base: string) {
  const expected = await widgetInstructions(page, base);
  // Capture what would be copied without modifying the system clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      async value(text: string) {
        document.documentElement.dataset.copiedExample = text;
      },
    });
  });
  await page.getByRole("button", { name: "Copy", exact: true }).last().click();
  assert.equal(
    await page.locator("html").getAttribute("data-copied-example"),
    expected,
  );
  const original = page.viewportSize();
  assert(original);
  await page.setViewportSize({ width: 320, height: 860 });
  try {
    const active = await page
      .getByRole("tab", { name: "Widget", exact: true, selected: true })
      .boundingBox();
    assert(active && active.x >= 0 && active.x + active.width <= 320);
    // At either end of the horizontal scroll range, the entire code viewport
    // must stay clear of its own copy button.
    const clear = await page.locator("pre.shiki").evaluateAll((examples) =>
      examples.map((example) => {
        const area = example.closest(".scrollbar")!;
        const copy = area.parentElement!.querySelector("button")!;
        return (
          area.getBoundingClientRect().right <=
          copy.getBoundingClientRect().left
        );
      }),
    );
    assert.deepEqual(clear, [true, true]);
  } finally {
    await page.setViewportSize(original);
  }
}
