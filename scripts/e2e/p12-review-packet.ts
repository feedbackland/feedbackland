import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright";
import {
  releaseFixtures,
  mediaDescriptions,
  sha256,
} from "../ai-release-fixtures";
import { reviewPacket, writeReviewPacket } from "../ai-review-packet";
import { validateLabelReview } from "../measure-ai";
import { toolEnvironment } from "./run";

export async function verifyReviewPacket(path?: string) {
  const fixtures = await releaseFixtures();
  const temp = await mkdtemp(join(tmpdir(), "p12-packet-test-"));
  try {
    const commit = path
      ? (await readFile(path, "utf8")).match(/id="commit">([a-f0-9]+)</)?.[1]
      : "a".repeat(40);
    assert(commit);
    const packet = reviewPacket(fixtures, commit);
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
        const download = page.waitForEvent("download", { timeout: 10000 });
        await save.click();
        const receipt = await download;
        assert.equal(
          receipt.suggestedFilename(),
          "p12-hydrogen-label-review.json",
        );
        const stream = await receipt.createReadStream();
        assert(stream);
        const chunks: Buffer[] = [];
        for await (const chunk of stream) chunks.push(Buffer.from(chunk));
        const approved = validateLabelReview(
          JSON.parse(Buffer.concat(chunks).toString("utf8")),
          fixtures,
          new Date().toISOString(),
        );
        assert.equal(approved.reviewer, "Packet QA");
        assert.equal(approved.manifestSha256, packet.digest);
        await receipt.delete();
        await page.reload();
        assert(
          (await name.inputValue()) === "" &&
            !(await check.isChecked()) &&
            (await save.isDisabled()),
        );
        assert.deepEqual(errors, [], engine.name());
        engines.push(engine.name());
      } finally {
        await browser.close();
      }
    }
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
