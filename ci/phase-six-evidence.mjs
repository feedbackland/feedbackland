import assert from "node:assert/strict";
import { appendFile, lstat, readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const browserArtifact =
  /^(?:(?:auth-|drawer-|failure-|social-)[a-z0-9.-]+\.(?:png|txt)|attachment-(?:lan|walkthrough)\.png)$/;
const privateBrowserCapture =
  /^(?:social-(?:errors-)?(?:chromium|firefox|webkit)(?:-\d+)?|failure-(?:navigation|isolation)-[a-z0-9-]+)\.json$/;

export async function checkedRunFiles(root) {
  const entries = await readdir(root, { withFileTypes: true }).catch(
    (error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  if (!entries.length) return [];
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
  const summary = JSON.parse(await readFile(join(dir, "summary.json"), "utf8"));
  assert(
    summary.runId === entry.name &&
      summary.phase === "6" &&
      Array.isArray(summary.checks),
    "Summary belongs to another run",
  );
  if (summary.status === "passed") {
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
  }
  const upload = [];
  for (const file of files) {
    // Raw browser frames and request diagnostics can contain transient identifiers.
    if (privateBrowserCapture.test(file.name)) continue;
    assert(
      file.name === "summary.json" ||
        file.name === "surfaces.json" ||
        browserArtifact.test(file.name),
      "Unexpected file in acceptance evidence",
    );
    const path = join(dir, file.name);
    const bytes = await readFile(path);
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
  return upload.sort();
}

async function publish() {
  const files = await checkedRunFiles(process.env.EVIDENCE_ROOT);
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
