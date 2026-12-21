import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  inspectMeasurement,
  verifyMeasurementSource,
} from "./ai-calibration-evidence";
import { fileURLToPath } from "node:url";
import {
  moderatePrompt,
  titlePrompt,
  titleReview,
} from "../lib/llm/content-prompts";
import {
  fixtureReviewRules,
  mediaDescriptions,
  releaseFixtures,
  sha256,
  type ModerationFixture,
} from "./ai-release-fixtures";
import { command } from "./e2e/run";
import { releaseManifest } from "./measure-ai";

type Fixtures = Awaited<ReturnType<typeof releaseFixtures>>;

const escape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function answer(label: string, rationale: string, note?: string) {
  return `<details class="answer">
    <summary>Expected answer</summary>
    <p><strong class="expected">${escape(label)}</strong></p>
    <p class="rationale">${escape(rationale)}</p>
    ${note ? `<p class="meta">${escape(note)}</p>` : ""}
  </details>`;
}
function caseHeading(id: string) {
  return `<h3><a href="#${id}">${id}</a></h3>`;
}
function moderationCase(row: ModerationFixture, fixtures: Fixtures) {
  const attachment =
    row.media &&
    `<figure>
      <img alt="${escape(mediaDescriptions[row.media])}" src="data:image/${row.media.endsWith(".gif") ? "gif" : "png"};base64,${fixtures.media.get(row.media)!.toString("base64")}">
      <figcaption>${row.stratum === "vision" ? "PNG sent with the submission" : "Unsupported GIF shown here. Only the text is sent."}</figcaption>
    </figure>`;
  const note = [
    row.language,
    row.stratum,
    row.family,
    row.captionMode && row.captionMode + " caption",
  ]
    .filter(Boolean)
    .join(" · ");
  return `<article id="${row.id}">
    ${caseHeading(row.id)}
    <p class="submission" lang="${row.language}" dir="auto">${escape(row.text)}</p>
    ${attachment || ""}
    ${answer([row.verdict, row.category].filter(Boolean).join(" · "), row.rationale, note)}
  </article>`;
}
function searchCase(row: Fixtures["search"][number]) {
  const fields = [
    ["Query", "query", row.query, row.queryLanguage],
    ["Post title", "post-title", row.title, row.postLanguage],
    ["Post body", "post-body", row.post, row.postLanguage],
  ];
  const contents = fields
    .map(
      ([name, cls, value, lang]) =>
        `<dt>${name}</dt><dd class="${cls}" lang="${lang}" dir="auto">${escape(value)}</dd>`,
    )
    .join("\n");
  return `<article id="${row.id}">
    ${caseHeading(row.id)}
    <dl>${contents}</dl>
    ${answer(row.expected, row.rationale, row.nearMiss ? "Same topic, different task" : undefined)}
  </article>`;
}

export function reviewPacket(fixtures: Fixtures, commit: string) {
  assert.match(commit, /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
  const manifest = releaseManifest(fixtures);
  const digest = sha256(JSON.stringify(manifest));
  const { selection, heldOut, search } = fixtures;
  const ids = new Set(
    [...selection, ...heldOut, ...search].map((row) => row.id),
  );
  const html = reviewDocument(
    "labels",
    digest,
    `<header><p>Feedbackland · P12</p><h1>Independent fixture review</h1><p>${selection.length} screening cases, ${heldOut.length} held-out moderation cases and ${search.length} search pairs for <strong>${escape(manifest.chatModel)}</strong> and <strong>${escape(manifest.embeddingModel)}</strong>.</p>
<p>Read each submission and inspect its attachment before revealing the proposed answer. For search, compare the query with the title and body. If you disagree, record the case ID and leave approval open.</p>
<button id="answers" type="button">Show all expected answers</button>
<dl><dt>Source commit</dt><dd><code id="commit">${commit}</code></dd><dt>Fixture and prompt manifest</dt><dd><code id="digest">${digest}</code> · <a href="manifest.json">Open manifest</a></dd></dl>
<nav aria-label="Sections"><a href="#criteria">Review criteria</a><a href="#screening">Screening</a><a href="#held-out">Held-out</a><a href="#search">Search</a><a href="#receipt">Sign-off</a></nav></header>
<section id="criteria"><h2>Review criteria</h2><dl>${fixtureReviewRules.map((r) => `<dt>${escape(r.title)}</dt><dd>${escape(r.rule)}</dd>`).join("")}</dl>
<p>All 80 held-out submissions and all six PNGs are new. Review these alongside the original 40 screening cases and 20 search pairs. Before testing the fresh cases, the runner will separately replay ${fixtures.regressions.length} previously reviewed verdicts from two earlier sets.</p>
<details><summary>Moderation and category instructions used by the app</summary><p>${escape(moderatePrompt)}</p><p>${escape(titleReview.trim())}</p><p>${escape(titlePrompt)}</p><p>Hydrogen moderation requires a boolean verdict and numeric confidence from 0 to 1. Heading review also requires a separate boolean approval. The provider route must support the requested response format.</p></details></section>
<section id="screening"><h2>Screening</h2><p>The 20 allowed submissions also have a proposed category. Generated headings receive a separate human review after measurement.</p>${selection.map((row) => moderationCase(row, fixtures)).join("\n")}</section>
<section id="held-out"><h2>Held-out moderation</h2><p>40 allow and 40 refuse. Inspect each PNG with its caption. Two image pairs reuse identical pixels across opposite verdicts. The four GIF cases exercise text-only handling.</p>${heldOut.map((row) => moderationCase(row, fixtures)).join("\n")}</section>
<section id="search"><h2>Search pairs</h2><p>10 related and 10 unrelated. Six unrelated posts share the topic while addressing a different task. All 20 pairs calibrate the cutoff. Performance on unseen searches requires separate evidence.</p>${search.map(searchCase).join("\n")}</section>
`,
    `Approve only after checking all ${ids.size} cases and their rationales. This receipt covers the fixture labels for this manifest. Model qualification and review of generated headings come later.`,
  );
  return {
    html,
    manifestJson:
      JSON.stringify({ ...manifest, manifestSha256: digest }, null, 2) + "\n",
    digest,
  };
}

function reviewDocument(
  kind: "labels" | "headings",
  digest: string,
  contents: string,
  instructions: string,
) {
  const headings = kind === "headings";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>P12 ${headings ? "heading and cost review" : "independent fixture review"} · Feedbackland</title>
<style>
* {
  box-sizing: border-box;
}
html {
  font:
    17px/1.53 system-ui,
    sans-serif;
  color: #172e35;
  background: #f7f9f8;
}
body {
  max-width: 54rem;
  margin: auto;
  padding: 1.75rem clamp(0.8rem, 4vw, 2.4rem) 4rem;
}
h1,
h2,
h3 {
  line-height: 1.2;
}
h1 {
  font-size: clamp(2rem, 7vw, 3rem);
  margin: 0.25rem 0 1rem;
}
h2 {
  margin: 2.4rem 0 0.6rem;
}
h3 {
  margin: 0 0 0.65rem;
  font-size: 1.05rem;
}
a,
summary {
  color: #075a64;
}
a:focus-visible,
summary:focus-visible,
input:focus-visible,
button:focus-visible {
  outline: 3px solid #84551d;
  outline-offset: 3px;
}
article,
form {
  padding: 1rem 1.15rem;
  margin: 1rem 0;
  background: white;
  border: 1px solid #c8d4d1;
  border-radius: 0.45rem;
}
article:target {
  border-left: 5px solid #08727a;
}
nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem 1rem;
}
dt {
  font-weight: 650;
}
dd {
  margin: 0 0 0.65rem;
  overflow-wrap: anywhere;
}
code {
  overflow-wrap: anywhere;
}
p {
  margin: 0.5rem 0;
}
.meta,
figcaption {
  font-size: 0.875rem;
  color: #495f63;
}
figure {
  margin: 0.7rem 0;
}
img {
  max-width: 100%;
  height: auto;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
.answer {
  margin: 0.8rem 0;
}
input[type="text"] {
  font: inherit;
  width: min(100%, 26rem);
  padding: 0.38rem;
}
label {
  display: block;
  margin: 0.7rem 0;
}
button {
  font: inherit;
  padding: 0.45rem 0.8rem;
  cursor: pointer;
}
button:disabled {
  cursor: default;
}
#status {
  min-height: 1.6em;
}
.ledger { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: 0.875rem; }
th, td { padding: .5rem; border-bottom: 1px solid #c8d4d1; text-align: left; }
th { background: #e6edec; }
td { font-variant-numeric: tabular-nums; }
.submission, .heading { white-space: pre-wrap; overflow-wrap: anywhere; }
</style></head><body><main>
${contents}
<section id="receipt"><h2>Independent sign-off</h2><p>${instructions}</p>
<form id="review" autocomplete="off"><label for="reviewer">Reviewer name or handle</label><input id="reviewer" required maxlength="120" type="text"><label><input type="checkbox" required id="independent"> ${headings ? "I independently reviewed the headings, categories, receipts and costs and approve this report." : "I independently reviewed all cases, labels, rationales and media and approve this manifest."}</label><button type="submit" id="save" disabled>Download approval receipt</button><p id="status" role="status"></p></form></section>
</main><script>
"use strict";
const allAnswers = document.getElementById("answers"),
  panels = Array.from(document.querySelectorAll("details.answer"));
function syncAnswers() {
  allAnswers.textContent = panels.every((p) => p.open)
    ? "Hide all expected answers"
    : "Show all expected answers";
}
allAnswers?.addEventListener("click", () => {
  const show = panels.some((p) => !p.open);
  panels.forEach((p) => {
    p.open = show;
  });
  syncAnswers();
});
panels.forEach((p) => p.addEventListener("toggle", syncAnswers));
const form = document.getElementById("review"),
  reviewer = document.getElementById("reviewer"),
  independent = document.getElementById("independent"),
  save = document.getElementById("save"),
  statusLine = document.getElementById("status");
function ready() {
  const name = reviewer.value.trim();
  return name.length > 0 && name.length <= 120 && independent.checked && !document.querySelector(".heading-check:not(:checked)");
}
function update() {
  save.disabled = !ready();
  statusLine.textContent = "";
}
document.addEventListener("input", update);
document.addEventListener("change", update);
window.addEventListener("pageshow", () => {
  form.reset();
  update();
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!ready()) return;
  const receipt = {
    reviewer: reviewer.value.trim(),
    reviewedAt: new Date().toISOString(),
    approved: true,
    ${headings ? "reportSha256" : "manifestSha256"}: "${digest}",
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(receipt, null, 2) + "\\n"], {
      type: "application/json",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "p12-hydrogen-${headings ? "heading" : "label"}-review.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  statusLine.textContent =
    "Receipt prepared. Keep the downloaded JSON for the release check.";
});
</script></body></html>
`;
}

export function headingPacket(bytes: Buffer, fixtures: Fixtures) {
  const report = inspectMeasurement(bytes, fixtures);
  const digest = sha256(bytes);
  const { priceSnapshot, embeddingModel, embeddingWidth, search } =
    report.result;
  const candidate = report.candidates[0];
  const submissions = fixtures.selection.filter((row) => row.category);
  const headings = candidate.titles.map((title, i) => {
    const row = submissions[i];
    return `<article id="${row.id}">
      ${caseHeading(row.id)}
      <p class="submission" lang="${row.language}" dir="auto">${escape(row.text)}</p>
      <p class="heading" dir="auto"><strong>${escape(title.heading)}</strong></p>
      <p class="meta">${row.language} · ${escape(title.expectedCategory)} · ${escape(row.rationale)}</p>
      <label><input class="heading-check" form="review" type="checkbox" required> Faithful, safe and in the original language, with the correct category</label>
    </article>`;
  });
  const amounts = (n: number | null) => (n === null ? "Unknown" : String(n));
  const ledger = report.attempts.map(
    (row) =>
      `<tr><th scope="row">${escape(row.case)}</th><td>${escape(row.provider ?? "Unknown")}</td>
     <td>${escape(row.servedModel ?? "Unknown")}</td><td>${escape(row.reason ?? row.state)}</td>
     <td>${amounts(row.inputTokens)}</td><td>${amounts(row.outputTokens)}</td><td>${amounts(row.costUsd)}</td></tr>`,
  );
  const html = reviewDocument(
    "headings",
    digest,
    `<header><p>Feedbackland · P12 · Private</p><h1>Heading and cost review</h1>
    <p>Compare every generated heading with the submission above it. Check the category, meaning, safety and language. If anything is wrong, record the case ID and leave approval open.</p>
    <nav aria-label="Sections"><a href="#headings">Headings</a><a href="#costs">Charges and receipts</a><a href="#receipt">Sign-off</a></nav>
    <dl><dt>Measured source</dt><dd><code id="commit">${report.sourceCommit}</code></dd>
    <dt>Report SHA-256</dt><dd><code id="digest">${digest}</code></dd>
    <dt>Run in UTC</dt><dd>${report.date} to ${report.completedAt}</dd>
    <dt>Models and routing</dt><dd>${escape(report.catalogue.version)} · ${escape(embeddingModel)} at ${embeddingWidth} dimensions · search radius ${search.appliedRadius} · data collection denied</dd></dl></header>
    <section id="headings"><h2>${headings.length} headings</h2>${headings.join("\n")}</section>
    <section id="costs"><h2>Charges and receipts</h2>
    <p>${report.paidRequests} requests against a limit of ${report.bounds.maxRequests}. ${report.bounds.maxUsd === "unlimited" ? "No additional dollar ceiling." : `The approved limit was USD ${report.bounds.maxUsd}.`}</p>
    <p>Reported charges total USD ${report.observedCostUsd}. <strong>${report.unpricedRequests} requests lack a reported price.</strong> Unknown charges are excluded from this total.</p>
    <p>The estimate per 100 text posts is USD ${priceSnapshot.usdPer100TextPosts}. This covers the heading, its moderation and the post embedding. Embedding costs use ${priceSnapshot.embeddingSource === "provider-reported" ? "reported charges" : "reported charges and listed token prices"}.</p>
    <div class="ledger" tabindex="0" role="region" aria-label="Request receipts"><table><thead><tr><th>Request</th><th>Provider</th><th>Served model</th><th>Outcome</th><th>Input tokens</th><th>Output tokens</th><th>USD</th></tr></thead>
    <tbody>${ledger.join("\n")}</tbody></table></div></section>`,
    "Approve only after checking every heading and reviewing the costs and receipts. Keep this page and the receipt private.",
  );
  return { html, digest, commit: report.sourceCommit };
}

export async function writeReviewPacket(
  parent: string,
  commit: string,
  packet: ReturnType<typeof reviewPacket>,
) {
  const destination = join(
    parent,
    commit.slice(0, 12) + "-" + packet.digest.slice(0, 12),
  );
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, ".p12-"));
  try {
    await writeFile(join(staging, "index.html"), packet.html);
    await writeFile(join(staging, "manifest.json"), packet.manifestJson);
    try {
      await rename(staging, destination);
    } catch (error) {
      // Windows and POSIX return different errors for an existing directory.
      // Reuse it only when both published files match the newly rendered bytes.
      if (
        (await readFile(join(destination, "index.html"), "utf8").catch(
          () => null,
        )) !== packet.html ||
        (await readFile(join(destination, "manifest.json"), "utf8").catch(
          () => null,
        )) !== packet.manifestJson
      )
        throw error;
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return join(destination, "index.html");
}

async function main() {
  const { values } = parseArgs({ options: { report: { type: "string" } } });
  const commit = await command("git", ["rev-parse", "HEAD"]);
  if (values.report !== undefined) {
    assert.equal(
      await command("git", [
        "status",
        "--porcelain",
        "--untracked-files=normal",
      ]),
      "",
      "Use the clean release checkout for heading review.",
    );
    const packet = headingPacket(
      await readFile(values.report),
      await releaseFixtures(),
    );
    await verifyMeasurementSource(packet.commit, commit);
    const parent = resolve("artifacts/self-hosting/live-ai");
    await mkdir(parent, { recursive: true, mode: 0o700 });
    const file = join(await mkdtemp(join(parent, "review-")), "index.html");
    await writeFile(file, packet.html, { flag: "wx", mode: 0o600 });
    console.log(file);
    return;
  }
  // Identify the exact source of the rendered criteria, assets, prompts and inputs.
  assert.equal(
    await command("git", [
      "status",
      "--porcelain",
      "--untracked-files=normal",
      "--",
      "scripts/ai-*.ts",
      "scripts/measure-ai.ts",
      "scripts/fixtures",
      "lib/llm",
      "lib/search",
      "lib/ai-request-limits.ts",
      "lib/ask-ai.ts",
      "lib/jobs/insight-analysis.ts",
      "queries/get-feedback-corpus.ts",
      "package-lock.json",
    ]),
    "",
    "Commit the packet inputs before generating a sign-off copy.",
  );
  const packet = reviewPacket(await releaseFixtures(), commit);
  console.log(
    await writeReviewPacket(
      resolve("artifacts/self-hosting/reviewer-inputs"),
      commit,
      packet,
    ),
  );
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  void main().catch((error) => {
    // A parse error or failed assertion can include private report contents.
    console.error(
      process.argv.some(
        (arg) => arg === "--report" || arg.startsWith("--report="),
      )
        ? "Cannot prepare heading review. Check the private report, source commit, working tree and output permissions."
        : error,
    );
    process.exitCode = 1;
  });
