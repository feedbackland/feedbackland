import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { build } from "vite";
import { packedWidgetEntry } from "../scripts/e2e/packed-widget.ts";

const tmp = await mkdtemp(join(tmpdir(), "target-widget-"));
try {
  const { entry, integrity } = await packedWidgetEntry(tmp);
  if (process.env.GITHUB_ACTIONS === "true")
    assert.equal(integrity, process.env.WIDGET_INTEGRITY);
  const output = await build({
    configFile: false,
    envDir: false,
    root: resolve("ci/fixtures/target-host"),
    resolve: {
      alias: { "feedbackland-react": entry },
      dedupe: ["react", "react-dom", "use-sync-external-store"],
    },
    build: {
      outDir: resolve("artifacts/self-hosting/target-widget-host"),
      emptyOutDir: false,
    },
  });
  assert(output);
} finally {
  await rm(tmp, { recursive: true, force: true });
}
