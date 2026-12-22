import assert from "node:assert/strict";
import {
  appendFile,
  lstat,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { v5Receipt } from "./check-widget-release.mjs";
import {
  completePhaseSix,
  operatorEvidence,
  screenshotDigest,
  screenshots,
} from "./phase-six-contract.mjs";

const browserArtifact =
  /^(?:(?:auth-|drawer-|failure-|social-)[a-z0-9.-]+\.(?:png|txt)|attachment-(?:lan|walkthrough)\.png)$/;
const privateBrowserCapture =
  /^(?:social-(?:errors-)?(?:chromium|firefox|webkit)(?:-\d+)?|failure-(?:navigation|isolation)-[a-z0-9-]+)\.json$/;

export function packedV5(summary) {
  assert.equal(summary.phase, "6");
  assert.equal(summary.status, "passed");
  function passed(name) {
    const matches = summary.checks.filter(({ check }) => check === name);
    assert.equal(matches.length, 1, "Missing or duplicate " + name);
    assert.equal(matches[0].status, "passed");
    return matches[0].evidence;
  }
  const { widgetIntegrity } = passed(
    "surface/drawer-navigation-isolation-clipboard",
  );
  v5Receipt(widgetIntegrity);
  for (const engine of ["chromium", "firefox", "webkit"]) {
    const email = passed("auth/browser-" + engine);
    assert.equal(email.widgetIntegrity, widgetIntegrity);
    assert.equal(email.widgetEmail.actualWidget, true);
    assert.equal(email.widgetEmail.sandbox, "checked");
    const social = passed("social/browser-" + engine);
    assert.equal(social.engine, engine);
    assert.equal(social.widgetIntegrity, widgetIntegrity);
    assert.equal(social.helmetIntegrity, widgetIntegrity);
    assert(
      social.cases.some((row) => row.helmet && row.coop && row.embeddedScope),
    );
  }
  return widgetIntegrity;
}

export async function checkedRunFiles(root, sourceCommit) {
  const entries = await readdir(root, { withFileTypes: true }).catch(
    (error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  if (!entries.length) return { files: [] };
  assert(
    (await lstat(root)).isDirectory() && entries.length === 1,
    "Expected a fresh, single-run evidence directory",
  );
  const [entry] = entries;
  assert(
    entry.isDirectory() && /^p07-\d+-[a-f0-9]{8}$/.test(entry.name),
    "Unexpected evidence location",
  );
  const dir = join(root, entry.name);
  const files = await readdir(dir, { withFileTypes: true });
  assert(
    files.every((file) => file.isFile()),
    "Unexpected file in acceptance evidence",
  );
  const summaryBytes = await readFile(join(dir, "summary.json"));
  const summary = JSON.parse(summaryBytes.toString("utf8"));
  assert(
    summary.runId === entry.name &&
      summary.phase === "6" &&
      ["passed", "failed", "running"].includes(summary.status) &&
      Array.isArray(summary.checks),
    "Summary belongs to another run",
  );
  let integrity;
  if (summary.status === "passed") {
    assert(sourceCommit, "Missing CI source commit");
    completePhaseSix(summary.checks, summary.image, sourceCommit);
    assert(
      JSON.stringify(summary.operatorEvidence) ===
        JSON.stringify(operatorEvidence),
      "Missing phase 6 operator obligations",
    );
    integrity = packedV5(summary);
    const surface = summary.checks.find(
      (row) => row.check === "surface/drawer-navigation-isolation-clipboard",
    );
    assert(
      surface?.status === "passed" &&
        files.some((file) => file.name === "surfaces.json"),
      "Missing successful drawer evidence",
    );
    const rows = surface.evidence.navigation;
    assert.equal(rows.length, 9);
    for (const engine of ["chromium", "firefox", "webkit"]) {
      for (const mode of ["reload", "mismatch", "502"]) {
        const row = rows.find((r) => r.engine === engine && r.mode === mode);
        assert(
          row &&
            Number.isSafeInteger(row.recoveredDocuments) &&
            row.recoveredDocuments > 0 &&
            Number.isSafeInteger(row.injected) &&
            (mode === "reload" ? row.injected === 0 : row.injected > 0) &&
            files.some((file) => file.name === `drawer-${engine}-${mode}.png`),
          `Missing drawer recovery proof for ${engine} ${mode}`,
        );
      }
    }
    assert(
      summary.screenshots &&
        Object.keys(summary.screenshots).length === screenshots.length &&
        screenshots.every(
          (name) =>
            Object.hasOwn(summary.screenshots, name) &&
            files.some((file) => file.name === name),
        ),
      "Incomplete phase 6 screenshots",
    );
  }
  const upload = [];
  for (const file of files) {
    // Raw browser frames and request diagnostics can contain transient identifiers.
    if (privateBrowserCapture.test(file.name)) continue;
    assert(
      file.name === "summary.json" ||
        file.name === "surfaces.json" ||
        (integrity
          ? screenshots.includes(file.name)
          : browserArtifact.test(file.name)),
      "Unexpected file in acceptance evidence",
    );
    const path = join(dir, file.name);
    const bytes =
      file.name === "summary.json" ? summaryBytes : await readFile(path);
    if (integrity && file.name.endsWith(".png")) {
      assert(
        summary.screenshots[file.name] === screenshotDigest(bytes),
        "Screenshot does not match the run summary",
      );
    }
    assert(
      !/PRIVATE KEY|AIza[0-9A-Za-z_-]{30,}|sk-or-v1-/.test(
        bytes.toString("latin1"),
      ),
      "Evidence requires private review",
    );
    if (file.name === "surfaces.json") {
      const surface = summary.checks.find(
        (row) =>
          row.check === "surface/drawer-navigation-isolation-clipboard" &&
          row.status === "passed",
      );
      const data = JSON.parse(bytes.toString("utf8"));
      assert(
        surface && data.image === summary.image,
        "Surface evidence belongs to another run",
      );
      assert.deepEqual(
        data,
        surface.evidence,
        "Surface evidence differs from the run summary",
      );
    }
    upload.push(path);
  }
  return { files: upload.sort(), integrity };
}

async function publish() {
  const { files, integrity } = await checkedRunFiles(
    process.env.EVIDENCE_ROOT,
    process.env.SOURCE_COMMIT,
  );
  if (integrity) {
    assert.equal(
      integrity,
      process.env.WIDGET_INTEGRITY,
      "V5 and clean React installs used different archives",
    );
    const attempt = process.env.GITHUB_RUN_ATTEMPT;
    assert.match(attempt, /^[1-9]\d*$/);
    const receipt = join(
      process.env.RUNNER_TEMP,
      "widget-v5-" + attempt + ".txt",
    );
    await writeFile(receipt, v5Receipt(integrity), { flag: "wx" });
    console.log(
      "Verified packed V5 on Chromium, Firefox and WebKit",
      integrity,
    );
  }
  if (files.length)
    await appendFile(
      process.env.GITHUB_OUTPUT,
      ["files<<P12_EVIDENCE_FILES", ...files, "P12_EVIDENCE_FILES", ""].join(
        "\n",
      ),
    );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  void publish().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
