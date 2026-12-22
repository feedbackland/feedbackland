import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkedRunFiles, packedV5 } from "../../ci/phase-six-evidence.mjs";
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
    const image = "sha256:" + "1".repeat(64);
    const navigation = ["chromium", "firefox", "webkit"].flatMap((engine) =>
      ["reload", "mismatch", "502"].map((mode) => ({
        engine,
        mode,
        injected: mode === "reload" ? 0 : 1,
        recoveredDocuments: 1,
      })),
    );
    const widgetIntegrity = "sha512-" + Buffer.alloc(64).toString("base64");
    const surfaces = { image, headers: "passed", navigation, widgetIntegrity };
    const widgetChecks = ["chromium", "firefox", "webkit"].flatMap((engine) => [
      {
        check: "auth/browser-" + engine,
        status: "passed",
        evidence: {
          widgetIntegrity,
          widgetEmail: { actualWidget: true, sandbox: "checked" },
        },
      },
      {
        check: "social/browser-" + engine,
        status: "passed",
        evidence: {
          engine,
          widgetIntegrity,
          helmetIntegrity: widgetIntegrity,
          cases: [{ helmet: true, coop: true, embeddedScope: true }],
        },
      },
    ]);
    const summary = {
      runId: id,
      phase: "6",
      image,
      status: "passed",
      checks: [
        {
          check: "surface/drawer-navigation-isolation-clipboard",
          status: "passed",
          evidence: surfaces,
        },
        ...widgetChecks,
      ] as const,
    };
    const names = [
      "summary.json",
      "surfaces.json",
      ...navigation.map(({ engine, mode }) => `drawer-${engine}-${mode}.png`),
      "auth-chromium.png",
      "auth-firefox.png",
      "auth-webkit.png",
      "attachment-walkthrough.png",
      "attachment-lan.png",
    ];
    const expected = names.map((name) => join(dir, name)).sort();
    await writeFile(join(dir, "summary.json"), JSON.stringify(summary));
    await writeFile(join(dir, "surfaces.json"), JSON.stringify(surfaces));
    for (const name of names.slice(2))
      await writeFile(join(dir, name), "fixture image");
    assert.deepEqual(await checkedRunFiles(root), expected);
    for (const change of [
      { widgetIntegrity: "sha512-" + Buffer.alloc(64, 1).toString("base64") },
      { helmetIntegrity: undefined },
      { engine: "chromium" },
      { cases: [] },
    ]) {
      const bad = structuredClone(summary);
      Object.assign(bad.checks.at(-1)!.evidence, change);
      assert.throws(() => packedV5(bad));
    }
    assert.throws(() =>
      packedV5({ ...summary, checks: summary.checks.slice(0, -1) }),
    );
    assert.throws(() =>
      packedV5({ ...summary, checks: [...summary.checks, widgetChecks[0]] }),
    );
    const screenshot = join(dir, "drawer-webkit-502.png");
    await rm(screenshot);
    await assert.rejects(checkedRunFiles(root), /proof for webkit 502/);
    await writeFile(screenshot, "fixture image");
    for (const change of [
      { injected: 0 },
      { recoveredDocuments: 0 },
      { engine: "firefox" },
    ]) {
      const bad = structuredClone(summary);
      Object.assign(bad.checks[0].evidence.navigation.at(-1)!, change);
      await writeFile(join(dir, "summary.json"), JSON.stringify(bad));
      await assert.rejects(checkedRunFiles(root), /proof for webkit 502/);
    }
    await writeFile(
      join(dir, "summary.json"),
      JSON.stringify({ ...summary, status: "failed" }),
    );
    for (const name of [
      "social-errors-webkit.json",
      "failure-navigation-firefox-reload.json",
    ]) {
      await writeFile(join(dir, name), '{"frames":["private fixture detail"]}');
    }
    await writeFile(join(dir, "auth-webkit-failure.txt"), "Fixture failed");
    assert.deepEqual(
      await checkedRunFiles(root),
      [...expected, join(dir, "auth-webkit-failure.txt")].sort(),
    );
    await writeFile(
      join(dir, "surfaces.json"),
      JSON.stringify({ ...surfaces, headers: "other" }),
    );
    await assert.rejects(checkedRunFiles(root), /differs from the run summary/);
    await writeFile(join(dir, "surfaces.json"), JSON.stringify(surfaces));
    await writeFile(join(dir, "calibration.json"), '{"vectors":[]}');
    await assert.rejects(checkedRunFiles(root), /Unexpected file/);
    await assert.rejects(checkedRunFiles(tmp), /single-run/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  for (const program of [join(tmpdir(), "git"), "git --version", "", "./node"])
    await assert.rejects(command(program, []), /Unrecognized test executable/);
  await assert.rejects(
    command("bash", ["-c", "exit 0"]),
    /Unrecognized recovery script/,
  );
  const literal = "path with spaces & punctuation";
  assert.equal(
    await command(process.execPath, [
      "-e",
      "console.log(process.argv[1])",
      literal,
    ]),
    literal,
  );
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
