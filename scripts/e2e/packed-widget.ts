import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { command } from "./run";

// Build first. Each browser host unpacks exactly the bytes npm would distribute
// into its own disposable directory. No registry access or lifecycle scripts.
export async function packedWidgetEntry(directory: string) {
  const root = join(directory, "packed-widget");
  await mkdir(root, { mode: 0o700 });
  const forbidden = new RegExp(
    JSON.parse(await readFile("ci/fixtures/residue.json", "utf8"))
      .widgetPattern,
    "i",
  );
  const [pack] = JSON.parse(
    await command(
      "npm",
      [
        "pack",
        "-w",
        "feedbackland-react",
        "--pack-destination",
        root,
        "--ignore-scripts",
        "--offline",
        "--json",
        "--loglevel=error",
      ],
      { env: { NPM_CONFIG_CACHE: join(root, "cache") } },
    ),
  );
  assert.equal(pack.name, "feedbackland-react");
  assert.match(pack.version, /^3\.\d+\.\d+$/);
  assert.equal(pack.filename, "feedbackland-react-" + pack.version + ".tgz");
  assert.equal(
    pack.integrity,
    "sha512-" +
      createHash("sha512")
        .update(await readFile(join(root, pack.filename)))
        .digest("base64"),
  );
  const names = new Set(pack.files.map((file: { path: string }) => file.path));
  for (const required of [
    "package.json",
    "README.md",
    "LICENSE",
    "dist/feedbackland-react.js",
    "dist/feedbackland-react.cjs",
    "dist/index.d.ts",
    "dist/FeedbackButton.d.ts",
  ])
    assert(names.has(required));
  for (const path of names) {
    assert(
      typeof path === "string" &&
        !path.includes("..") &&
        /^(?:package\.json|README\.md|LICENSE|dist\/[\w./-]+)$/.test(path),
      "Unexpected file in packed widget",
    );
  }
  await command("tar", ["-xzf", pack.filename], { cwd: root });
  const read = (file: string) => readFile(join(root, "package", file), "utf8");
  const pkg = JSON.parse(await read("package.json"));
  assert.equal(pkg.name, pack.name);
  assert.equal(pkg.version, pack.version);
  assert.equal(pkg.private, false);
  assert.equal(pkg.publishConfig, undefined);
  assert.deepEqual(pkg.repository, {
    type: "git",
    url: "git+https://github.com/feedbackland/feedbackland.git",
    directory: "feedbackland-react",
  });
  assert.equal(pkg.exports["."].types, "./dist/index.d.ts");
  assert.equal(pkg.exports["."].node, "./dist/feedbackland-react.cjs");
  assert.equal(pkg.exports["."].import, "./dist/feedbackland-react.js");
  const types = await read("dist/FeedbackButton.d.ts");
  assert.match(types, /url: string;/);
  assert.doesNotMatch(types, /url\?:/);
  assert.doesNotMatch(types, forbidden);
  const docs = (await read("README.md")).split("## Migrating from 2.x");
  assert.equal(docs.length, 2);
  assert.doesNotMatch(docs[0], forbidden);
  for (const file of [
    "dist/feedbackland-react.js",
    "dist/feedbackland-react.cjs",
  ]) {
    const js = await read(file);
    assert.match(js, /^(?:["']use strict["'];\s*)?["']use client["']/);
    assert.doesNotMatch(js, forbidden);
  }
  return {
    entry: join(root, "package", pkg.exports["."].import),
    integrity: String(pack.integrity),
  };
}
