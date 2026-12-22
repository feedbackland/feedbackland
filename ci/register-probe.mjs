import assert from "node:assert/strict";
import {
  copyFileSync,
  readFileSync,
  writeFileSync,
  constants,
  existsSync,
} from "node:fs";
import { resolve } from "node:path";

const root = resolve(process.argv[2]);
assert(!existsSync(resolve(root, ".git")), "Use a clean git archive");
assert.notEqual(root, process.cwd());
const path = resolve(root, "db/migrations/index.ts");
const registry = readFileSync(path, "utf8");
assert.doesNotMatch(registry, /9999_v3_probe/);
const marker = "} satisfies Record<string, Migration>;";
assert.equal(registry.split(marker).length, 2);
copyFileSync(
  resolve(root, "scripts/e2e/fixtures/9999_v3_probe.ts"),
  resolve(root, "db/migrations/9999_v3_probe.ts"),
  constants.COPYFILE_EXCL,
);
writeFileSync(
  path,
  registry
    .replace(
      "export const migrations =",
      'import * as probe from "./9999_v3_probe";\nexport const migrations =',
    )
    .replace(marker, '  "9999_v3_probe": probe,\n' + marker),
);
