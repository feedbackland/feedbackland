import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkedRunDirectory } from "../../ci/phase-six-evidence.mjs";
import { setupResponseObserver } from "./setup-browser";
import { command } from "./run";

async function main() {
  const monitor = setupResponseObserver(
    "https://fixture.invalid/api/auth/get-session",
  );
  const stalled = {
    url: () => "https://fixture.invalid/api/auth/get-session",
    status: () => 200,
    json: () => {
      throw Error("Reading this diagnostic body would stall setup");
    },
  };
  monitor.observe(stalled);
  monitor.observe({
    ...stalled,
    url: () => "https://fixture.invalid/elsewhere",
  });
  assert.deepEqual(monitor.statuses, [200]);

  const tmp = await mkdtemp(join(tmpdir(), "p12-upload-"));
  try {
    const root = join(tmp, "evidence"),
      id = "p07-123-cafebabe",
      dir = join(root, id);
    await mkdir(dir, { recursive: true });
    await mkdir(join(tmp, "live-ai"));
    await writeFile(
      join(tmp, "live-ai", "private-report.json"),
      '{"headings":["private"]}',
    );
    await writeFile(
      join(dir, "summary.json"),
      JSON.stringify({ runId: id, phase: "6", status: "failed" }),
    );
    assert.equal(await checkedRunDirectory(root), dir);
    await writeFile(join(dir, "calibration.json"), '{"vectors":[]}');
    await assert.rejects(checkedRunDirectory(root), /Unexpected file/);
    await assert.rejects(checkedRunDirectory(tmp), /single-run/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  assert.equal(
    await command(process.execPath, ["-e", "console.log('fixture success')"]),
    "fixture success",
  );
  await assert.rejects(
    command(process.execPath, [
      "-e",
      "console.error('fixture failure');process.exit(9)",
    ]),
    /failed \(9\):\s*fixture failure/,
  );
  // A graceful zero exit in response to SIGTERM must not erase the deadline.
  await assert.rejects(
    command(
      process.execPath,
      [
        "-e",
        "process.on('SIGTERM',()=>process.exit(0));setInterval(()=>{},1000)",
      ],
      { timeout: 500 },
    ),
    /timed out after 500ms/,
  );
  await assert.rejects(
    command(
      process.execPath,
      [
        "-e",
        "process.on('SIGTERM',()=>process.exit(0));process.stdout.write('x'.repeat(8192));setInterval(()=>{},1000)",
      ],
      { maxOutputBytes: 4096 },
    ),
    /exceeded output limit of 4096 bytes/,
  );
  process.env.DATABASE_URL = "fixture-must-not-be-forwarded";
  process.env.PLAYWRIGHT_BROWSERS_PATH = "/fixture-browsers";
  assert.equal(
    await command(process.execPath, [
      "-e",
      "console.log(JSON.stringify([Object.hasOwn(process.env,'DATABASE_URL'),process.env.PLAYWRIGHT_BROWSERS_PATH]))",
    ]),
    '[false,"/fixture-browsers"]',
  );
  console.log(
    "runner failures: passed (nonzero exit, deadline, output cap, browser path, credential isolation)",
  );
}
main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
