import assert from "node:assert/strict";
import { appendFile, lstat, readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function checkedRunDirectory(root) {
  const entries = await readdir(root, { withFileTypes: true }).catch(
    (error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  if (!entries.length) return;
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
  for (const file of await readdir(dir, { withFileTypes: true })) {
    assert(
      file.isFile() &&
        (file.name === "summary.json" || /\.(png|txt)$/.test(file.name)),
      "Unexpected file in acceptance evidence",
    );
    assert(
      !/PRIVATE KEY|AIza[0-9A-Za-z_-]{30,}|sk-or-v1-/.test(
        (await readFile(join(dir, file.name))).toString("latin1"),
      ),
      "Evidence requires private review",
    );
  }
  const summary = JSON.parse(await readFile(join(dir, "summary.json"), "utf8"));
  assert(
    summary.runId === entry.name && summary.phase === "6",
    "Summary belongs to another run",
  );
  return dir;
}

async function publish() {
  const directory = await checkedRunDirectory(process.env.EVIDENCE_ROOT);
  if (directory)
    await appendFile(
      process.env.GITHUB_OUTPUT,
      "directory=" + directory + "\n",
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
