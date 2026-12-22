// An existing measurement can follow the same application through PR #10's
// release steps. Compare Git blobs, never execute a file from either revision.
// This checks source equivalence only. It grants no publication authority.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { verifyRecord } from "./check-release-record.mjs";

const baseline = "1.0.0-rc.1";
const stable = "1.0.0";
const rc = /^1\.0\.0-rc\.([1-9]\d*)$/;
const store = "umbrel|casaos|coolify|dokploy|easypanel|zeabur|caprover";
const review = new RegExp("^deploy/(" + store + ")/REVIEW\\.md$");
const wrappers = new Set([
  "deploy/caprover/feedbackland.yml",
  "deploy/casaos/docker-compose.yml",
  "deploy/coolify/docker-compose.yml",
  "deploy/dokploy/docker-compose.yml",
  "deploy/dokploy/meta.json",
  "deploy/easypanel/index.ts",
  "deploy/easypanel/meta.yaml",
  "deploy/umbrel/feedbackland-board/docker-compose.yml",
  "deploy/umbrel/feedbackland-board/umbrel-app.yml",
  "deploy/zeabur/template.yaml",
]);
const prose = new Set([
  "README.md",
  "SELFHOSTING.md",
  "deploy/releases/NOTES.md",
  "deploy/retirement/RECORD.md",
  "deploy/TARGETS.md",
  "deploy/STORES.md",
]);
const json = (value) => JSON.stringify(value, null, 2) + "\n";

export function checkMeasurementSource(measured, applied, cwd = process.cwd()) {
  const git = (...args) =>
    execFileSync("git", ["--no-replace-objects", ...args], {
      cwd,
      encoding: "utf8",
      stdio: "pipe",
      timeout: 30000,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        SYSTEMROOT: process.env.SYSTEMROOT,
        GIT_NO_LAZY_FETCH: "1",
      },
    });
  const ancestor = (from, to) => git("merge-base", "--is-ancestor", from, to);
  for (const id of [measured, applied]) {
    assert.match(id, /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
    assert.equal(git("rev-parse", "--verify", id + "^{commit}").trim(), id);
  }
  ancestor(measured, applied);
  const changes = git(
    "diff",
    "--raw",
    "-z",
    "--no-renames",
    "--no-ext-diff",
    "--ignore-submodules=none",
    measured,
    applied,
    "--",
  ).split("\0");
  assert.equal(changes.pop(), "");
  const paths = new Map();
  for (let i = 0; i < changes.length; i += 2) {
    const path = changes[i + 1];
    const [before, after, , , status] = changes[i].split(" ");
    assert(
      after === "100644" &&
        ((status === "M" && before === ":100644") ||
          (status === "A" && before === ":000000")),
      "Unexpected release file change: " + path,
    );
    if (prose.has(path) || review.test(path) || /^docs\/.+\.md$/.test(path))
      continue;
    paths.set(path, status);
  }
  if (!paths.size) return;
  const read = (id, path) => git("cat-file", "blob", id + ":" + path);
  const pkg = (id) => JSON.parse(read(id, "package.json"));
  const verified = new Map();
  function record(name) {
    if (verified.has(name)) return verified.get(name);
    const edge = name === "pr10-edge";
    const version = edge ? baseline : name;
    assert(version === stable || rc.test(version));
    const file = "deploy/releases/" + name + ".json";
    assert.match(git("ls-tree", applied, "--", file), /^100644 blob /);
    const raw = read(applied, file);
    const row = JSON.parse(raw);
    assert(raw === json(row), "Expected the original release workflow JSON");
    // A diff against an earlier measurement only shows an addition, even
    // when the first record was subsequently edited or replaced.
    const commits = git("rev-list", "--max-count=2", applied, "--", file)
      .trim()
      .split("\n");
    assert.equal(commits.length, 1, "Published record was modified");
    assert.deepEqual(Object.keys(row).sort(), [
      "children",
      "indexDigest",
      "sourceCommit",
    ]);
    const digest = verifyRecord(version, row, {
      schemaVersion: 2,
      mediaType: "application/vnd.oci.image.index.v1+json",
      manifests: row.children.flatMap((child) => child.manifests),
    });
    const tag = edge
      ? "server-pr10-edge-" + row.sourceCommit
      : "server-v" + version;
    assert.equal(
      git("rev-parse", "--verify", "refs/tags/" + tag + "^{commit}").trim(),
      row.sourceCommit,
    );
    ancestor(row.sourceCommit, commits[0]);
    assert.equal(pkg(row.sourceCommit).version, version);
    verified.set(name, digest);
    return digest;
  }
  for (const [path, status] of paths) {
    const match =
      /^deploy\/releases\/(pr10-edge|1\.0\.0(?:-rc\.[1-9]\d*)?)\.json$/.exec(
        path,
      );
    if (!match) continue;
    assert.equal(status, "A", "Published records must be append-only");
    record(match[1]);
    paths.delete(path);
  }
  if (!paths.size) return;
  // Only release numbers may move. Require the exact canonical npm manifests
  // on both sides so duplicate keys, hooks, overrides and dependency drift fail.
  for (const [path, status] of paths) {
    assert(
      status === "M" &&
        (wrappers.has(path) ||
          [
            "package.json",
            "package-lock.json",
            "deploy/render-rc.yaml",
            "deploy/railway/TEMPLATE.md",
          ].includes(path)),
      "Measurement inputs changed: " + path,
    );
  }
  const from = pkg(measured).version,
    to = pkg(applied).version;
  const promoted = from !== to;
  if (promoted) {
    const old = rc.exec(from),
      next = rc.exec(to);
    assert(
      old && (to === stable || (next && BigInt(next[1]) > BigInt(old[1]))),
      "Invalid promotion",
    );
    record(baseline);
    for (const file of ["package.json", "package-lock.json"]) {
      assert(paths.delete(file), "Promotion requires both package versions");
      const original = read(measured, file),
        data = JSON.parse(original);
      assert(
        original === json(data) && data.version === from,
        "Unexpected manifest format",
      );
      data.version = to;
      if (file === "package-lock.json") {
        assert.equal(data.packages[""].version, from);
        data.packages[""].version = to;
      }
      assert.equal(
        read(applied, file) === json(data),
        true,
        "Only the server version may change in " + file,
      );
    }
  }
  // The seven store outputs are checked separately against the generator.
  // Permit only a literal version substitution and binding the pending image
  // to the verified stable index. Even one other byte (including code) fails.
  const image = "ghcr.io/feedbackland/feedbackland:";
  for (const path of paths.keys()) {
    const before = read(measured, path),
      after = read(applied, path);
    if (!wrappers.has(path)) {
      const target = after.match(
        /ghcr\.io\/feedbackland\/feedbackland:(1\.0\.0-rc\.[1-9]\d*)\b/,
      )?.[1];
      assert(promoted && target && (target === to || to === stable));
      if (to === stable) record(target);
      assert.equal(after, before.replace(image + from, image + target));
      continue;
    }
    let expected = before.replaceAll(from, to);
    if (to === stable && after !== expected) {
      expected = expected.replace(
        image + to + "@PENDING_SIGNED_INDEX",
        image + to + "@" + record(stable),
      );
    }
    assert(after === expected, "Generated release data drift: " + path);
  }
}

if (import.meta.main) {
  const [measured, ...extra] = process.argv.slice(2);
  assert(measured && !extra.length, "Supply the full measurement commit");
  assert.equal(
    execFileSync("git", ["status", "--porcelain", "--untracked-files=normal"], {
      encoding: "utf8",
    }).length,
    0,
    "Use the clean release checkout",
  );
  const applied = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  checkMeasurementSource(measured, applied);
  console.log("Eligible committed source", measured, applied);
}
