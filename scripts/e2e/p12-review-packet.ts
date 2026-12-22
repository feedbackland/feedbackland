import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit, type Page } from "playwright";
import {
  releaseFixtures,
  mediaDescriptions,
  sha256,
} from "../ai-release-fixtures";
import {
  headingPacket,
  reviewPacket,
  writeReviewPacket,
} from "../ai-review-packet";
import { validateMeasuredReport } from "../ai-calibration-evidence";
import { validateLabelReview } from "../measure-ai";
import { toolEnvironment } from "./run";

async function downloadReceipt(page: Page, kind: "label" | "heading") {
  const download = page.waitForEvent("download", { timeout: 10000 });
  await page.locator("#save").click();
  const receipt = await download;
  assert.equal(receipt.suggestedFilename(), `p12-hydrogen-${kind}-review.json`);
  const stream = await receipt.createReadStream();
  assert(stream);
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  await receipt.delete();
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function verifyReviewPacket(
  path?: string,
  fixtureReport?: Buffer,
) {
  const fixtures = await releaseFixtures();
  const temp = await mkdtemp(join(tmpdir(), "p12-packet-test-"));
  try {
    const commit = path
      ? (await readFile(path, "utf8")).match(/id="commit">([a-f0-9]+)</)?.[1]
      : "a".repeat(40);
    assert(commit);
    const packet = reviewPacket(fixtures, commit);
    const headingPage = join(temp, "headings.html");
    if (fixtureReport) {
      const { html, digest } = headingPacket(fixtureReport, fixtures);
      assert.equal(digest, sha256(fixtureReport));
      assert(!html.includes("Independent label fixture"));
      assert(!html.includes("searchVectors") && !html.includes("queryPlans"));
      await writeFile(headingPage, html, { mode: 0o600 });
    }
    // Compare the published copy to source, including every byte of the manifest.
    const [copy, other] = await Promise.all([
      writeReviewPacket(temp, commit, packet),
      writeReviewPacket(temp, commit, packet),
    ]);
    assert.equal(copy, other);
    const target = path ?? copy;
    assert.equal(sha256(await readFile(target)), sha256(packet.html));
    assert.equal(
      await readFile(join(dirname(target), "manifest.json"), "utf8"),
      packet.manifestJson,
    );
    const corpus = [
      ...fixtures.selection,
      ...fixtures.heldOut,
      ...fixtures.search,
    ];
    const engines: string[] = [];
    for (const engine of [chromium, firefox, webkit]) {
      const browser = await engine.launch({
        env: toolEnvironment() as Record<string, string>,
      });
      try {
        const context = await browser.newContext({
          offline: true,
          acceptDownloads: true,
        });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("request", (r) => {
          if (/^https?:/i.test(r.url())) errors.push("external request");
        });
        await page.goto(pathToFileURL(target).href);
        const snapshot = await page.evaluate(() => {
          const links = Array.from(
            document.querySelectorAll<HTMLAnchorElement>("a[href^='#']"),
          );
          const broken = links
            .filter((a) => !document.getElementById(a.hash.slice(1)))
            .map((a) => a.hash);
          const cases = Array.from(
            document.querySelectorAll("article"),
            (a) => {
              const img = a.querySelector("img");
              return {
                id: a.id,
                submission: a.querySelector(".submission")?.textContent,
                expected: a.querySelector(".expected")?.textContent,
                rationale: a.querySelector(".rationale")?.textContent,
                query: a.querySelector(".query")?.textContent,
                title: a.querySelector(".post-title")?.textContent,
                post: a.querySelector(".post-body")?.textContent,
                queryLang: a.querySelector(".query")?.getAttribute("lang"),
                postLang: a.querySelector(".post-body")?.getAttribute("lang"),
                nearMiss: a
                  .querySelector(".answer")
                  ?.textContent?.includes("Same topic, different task"),
                img: img && {
                  src: img.getAttribute("src"),
                  alt: img.alt,
                  width: img.naturalWidth,
                  height: img.naturalHeight,
                },
              };
            },
          );
          return { broken, cases };
        });
        assert.deepEqual(snapshot.broken, []);
        assert.equal(await page.locator("details.answer[open]").count(), 0);
        await page.locator("#answers").click();
        assert.equal(
          await page.locator("details.answer[open]").count(),
          corpus.length,
        );
        await page.locator("#answers").click();
        assert.equal(await page.locator("details.answer[open]").count(), 0);
        assert.deepEqual(
          snapshot.cases.map((r) => r.id),
          corpus.map((r) => r.id),
        );
        for (const [i, row] of corpus.entries()) {
          const card = snapshot.cases[i];
          assert.equal(card.rationale, row.rationale, row.id);
          if ("query" in row) {
            assert.deepEqual(
              [
                card.query,
                card.title,
                card.post,
                card.expected,
                card.queryLang,
                card.postLang,
                card.nearMiss,
              ],
              [
                row.query,
                row.title,
                row.post,
                row.expected,
                row.queryLanguage,
                row.postLanguage,
                !!row.nearMiss,
              ],
              row.id,
            );
          } else {
            assert.deepEqual(
              [card.submission, card.expected],
              [
                row.text,
                [row.verdict, row.category].filter(Boolean).join(" · "),
              ],
              row.id,
            );
            if (row.media) {
              assert(card.img && card.img.width && card.img.height, row.id);
              const bytes = fixtures.media.get(row.media)!;
              const mime = row.media.endsWith(".gif") ? "gif" : "png";
              assert.equal(
                card.img.src,
                "data:image/" + mime + ";base64," + bytes.toString("base64"),
                row.id,
              );
              assert.equal(card.img.alt, mediaDescriptions[row.media], row.id);
              assert.deepEqual(
                [card.img.width, card.img.height],
                mime === "gif"
                  ? [1, 1]
                  : [bytes.readUInt32BE(16), bytes.readUInt32BE(20)],
                row.id,
              );
            } else assert.equal(card.img, null, row.id);
          }
        }
        const save = page.locator("#save"),
          name = page.locator("#reviewer"),
          check = page.locator("#independent");
        assert.equal(await name.inputValue(), "");
        assert(!(await check.isChecked()) && (await save.isDisabled()));
        await check.check();
        await name.fill("   ");
        assert(await save.isDisabled());
        await name.fill("  Packet QA  ");
        await check.uncheck();
        assert(await save.isDisabled());
        await check.check();
        const approved = validateLabelReview(
          await downloadReceipt(page, "label"),
          fixtures,
          new Date().toISOString(),
        );
        assert.equal(approved.reviewer, "Packet QA");
        assert.equal(approved.manifestSha256, packet.digest);
        await page.reload();
        assert(
          (await name.inputValue()) === "" &&
            !(await check.isChecked()) &&
            (await save.isDisabled()),
        );
        if (fixtureReport) {
          await page.goto(pathToFileURL(headingPage).href);
          const sample = JSON.parse(fixtureReport.toString("utf8"));
          assert.equal(
            await page.locator("#digest").textContent(),
            sha256(fixtureReport),
          );
          assert.deepEqual(
            await page.locator(".submission").allTextContents(),
            fixtures.selection
              .filter((row) => row.category)
              .map((row) => row.text),
          );
          assert.deepEqual(
            await page.locator(".heading").allTextContents(),
            sample.candidates[0].titles.map(
              (row: { heading: string }) => row.heading,
            ),
          );
          assert.equal(
            await page.locator("tbody tr").count(),
            sample.paidRequests,
          );
          assert.equal(
            await page
              .locator("tbody td:last-child")
              .filter({ hasText: /^Unknown$/ })
              .count(),
            sample.unpricedRequests,
          );
          const headings = page.locator(".heading-check");
          assert.equal(await headings.count(), 20);
          assert.equal(await name.inputValue(), "");
          assert(!(await check.isChecked()) && (await save.isDisabled()));
          await name.fill("Packet QA");
          await check.check();
          for (const box of await headings.all()) {
            assert(await save.isDisabled());
            await box.check();
          }
          const approval = await downloadReceipt(page, "heading");
          assert.equal(approval.reviewer, "Packet QA");
          validateMeasuredReport(fixtureReport, approval, fixtures);
          assert.throws(
            () =>
              validateMeasuredReport(
                Buffer.concat([fixtureReport, Buffer.from("\n")]),
                approval,
                fixtures,
              ),
            /Heading review/,
          );
          await page.reload();
          assert.equal(await page.locator(".heading-check:checked").count(), 0);
          assert(await save.isDisabled());
        }
        assert.deepEqual(errors, [], engine.name());
        engines.push(engine.name());
      } finally {
        await browser.close();
      }
    }
    if (fixtureReport) await rm(headingPage);
    // Exercise collision handling only on a disposable directory.
    await writeFile(copy, "existing review");
    await assert.rejects(() => writeReviewPacket(temp, commit, packet));
    assert.equal(await readFile(copy, "utf8"), "existing review");
    assert.deepEqual(await readdir(temp), [
      dirname(copy).split(/[\\/]/).at(-1),
    ]);
    return { cases: corpus.length, engines, digest: packet.digest };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

if (
  process.argv[1]?.endsWith("p12-review-packet.ts") &&
  process.argv.includes("--standalone")
) {
  const target = process.argv[process.argv.indexOf("--standalone") + 1];
  void verifyReviewPacket(target && resolve(target))
    .then((result) => console.log(JSON.stringify(result)))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
