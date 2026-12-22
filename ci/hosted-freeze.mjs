// Produce only the three replacements for an isolated hosted-era checkout.
// This command never deploys to the hosted service or changes this workspace.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  mkdtempSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
const hosted = "be7fada388232effaf5ec11e4f41ea4bcff3f494";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const dest = process.argv[2];
const scratch = mkdtempSync(join(tmpdir(), "freeze-"));
try {
  assert.equal(
    git(
      "grep",
      "-l",
      "-E",
      "createOrgQuery|claimOrgQuery",
      hosted,
      "--",
      "app",
      "components",
      "trpc",
    ),
    hosted + ":components/app/create-org-wizard/actions.ts",
  );
  const files = [
    "app/get-started/page.tsx",
    "components/app/create-org-wizard/actions.ts",
    "components/app/create-org-wizard/claim.tsx",
  ];
  for (const name of files) {
    const from = git("show", hosted + ":" + name);
    assert(from.length);
    const to = readFileSync(
      "deploy/retirement/freeze/" + name.split("/").at(-1) + ".txt",
      "utf8",
    );
    assert.doesNotMatch(to, /Query|database|firebase|CreateOrgForm|SignUpIn/);
    if (name.endsWith("actions.ts")) {
      for (const action of ["createOrgAction", "claimOrgAction"])
        assert(to.includes("export const " + action));
      assert.equal(to.match(/\.action\(closed\)/g)?.length, 2);
      assert(to.includes("return { success: false"));
    }
    const path = join(scratch, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, to, { flag: "wx" });
  }
  if (dest) {
    const root = resolve(dest);
    mkdirSync(root, { mode: 0o700 });
    for (const name of files) {
      const path = join(root, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, readFileSync(join(scratch, name)), { flag: "wx" });
    }
  }
  console.log("PASS isolated hosted signup overlay for " + hosted);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
