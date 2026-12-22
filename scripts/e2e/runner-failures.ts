import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkedRunFiles, packedV5 } from "../../ci/phase-six-evidence.mjs";
import {
  phaseSixGroups,
  operatorEvidence,
  screenshotDigest,
  screenshots,
  completePhaseSix,
} from "../../ci/phase-six-contract.mjs";
import { samples } from "./image-fixtures";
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
    const source = "a".repeat(40);
    const readRun = () => checkedRunFiles(root, source);
    const surfaceCheck = "surface/drawer-navigation-isolation-clipboard";
    const ordinary = phaseSixGroups
      .filter(
        (name) =>
          name !== surfaceCheck &&
          !widgetChecks.some((row) => row.check === name),
      )
      .map((check) => ({
        check,
        status: "passed",
        evidence:
          check === "static/import-boundaries"
            ? { checkout: source }
            : check === "image/identity/filesystem"
              ? { imageId: image, sourceCommit: source }
              : "passed",
      }));
    const summary = {
      runId: id,
      phase: "6",
      image,
      status: "passed",
      operatorEvidence,
      screenshots: Object.fromEntries(
        screenshots.map((name) => [name, screenshotDigest(samples.png)]),
      ),
      checks: [
        {
          check: surfaceCheck,
          status: "passed",
          evidence: surfaces,
        },
        ...ordinary,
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
      await writeFile(join(dir, name), samples.png);
    assert.deepEqual(await readRun(), {
      files: expected,
      integrity: widgetIntegrity,
    });
    assert.equal(summary.checks.length, 47);
    assert.equal(screenshots.length, 14);
    await assert.rejects(
      checkedRunFiles(root, "b".repeat(40)),
      /requested commit/,
    );
    await assert.rejects(
      checkedRunFiles(root, undefined),
      /Missing CI source commit/,
    );
    const test = (checks: readonly unknown[]) =>
      completePhaseSix(checks, image, source);
    test([...summary.checks].reverse());
    const local = summary.checks.map((row) =>
      row.check === "image/identity/filesystem"
        ? { ...row, evidence: { imageId: image, sourceCommit: null } }
        : row,
    );
    completePhaseSix(local, image, null);
    assert.throws(() => test(local), /requested commit/);
    assert.throws(
      () => completePhaseSix(summary.checks, image, null),
      /requested commit/,
    );
    // An intact V5 group cannot compensate for omitted or unsuccessful work.
    for (const [i, row] of summary.checks.entries()) {
      const dropped = summary.checks.filter((_, n) => n !== i);
      assert.throws(() => test(dropped), /inventory/);
      assert.throws(() => test([...dropped, dropped[0]]), /duplicate/);
      assert.throws(
        () => test([...dropped, { ...row, status: "failed" }]),
        /Unsuccessful/,
      );
      for (const evidence of [undefined, null, "", [], {}])
        assert.throws(
          () => test([...dropped, { ...row, evidence }]),
          /Missing phase 6 evidence/,
        );
    }
    const save = (change: object) =>
      writeFile(
        join(dir, "summary.json"),
        JSON.stringify({ ...summary, ...change }),
      );
    await save({
      checks: summary.checks.filter(
        (row) => row.check !== "backup/restore-relocated",
      ),
    });
    await assert.rejects(readRun(), /inventory/);
    await save({ operatorEvidence: [] });
    await assert.rejects(readRun(), /operator obligations/);
    await save({ image: "sha256:" + "2".repeat(64) });
    await assert.rejects(readRun(), /one image/);
    await save({ screenshots: {} });
    await assert.rejects(readRun(), /Incomplete phase 6 screenshots/);
    await save({});
    const lan = join(dir, "attachment-lan.png");
    await rm(lan);
    await assert.rejects(readRun(), /Incomplete phase 6 screenshots/);
    await writeFile(lan, samples.gif);
    await assert.rejects(readRun(), /Screenshot does not match/);
    await writeFile(lan, samples.png);
    await writeFile(join(dir, "auth-chromium-failure.txt"), "unexpected");
    await assert.rejects(readRun(), /Unexpected file/);
    await rm(join(dir, "auth-chromium-failure.txt"));
    await save({ status: "running" });
    assert.equal((await readRun()).integrity, undefined);
    await save({});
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
    await assert.rejects(readRun(), /proof for webkit 502/);
    await writeFile(screenshot, samples.png);
    for (const change of [
      { injected: 0 },
      { recoveredDocuments: 0 },
      { engine: "firefox" },
    ]) {
      const bad = structuredClone(summary);
      Object.assign(bad.checks[0].evidence.navigation.at(-1)!, change);
      await writeFile(join(dir, "summary.json"), JSON.stringify(bad));
      await assert.rejects(readRun(), /proof for webkit 502/);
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
    assert.deepEqual(await readRun(), {
      files: [...expected, join(dir, "auth-webkit-failure.txt")].sort(),
      integrity: undefined,
    });
    await writeFile(
      join(dir, "surfaces.json"),
      JSON.stringify({ ...surfaces, headers: "other" }),
    );
    await assert.rejects(readRun(), /differs from the run summary/);
    await writeFile(join(dir, "surfaces.json"), JSON.stringify(surfaces));
    await writeFile(join(dir, "calibration.json"), '{"vectors":[]}');
    await assert.rejects(readRun(), /Unexpected file/);
    await assert.rejects(checkedRunFiles(tmp, source), /single-run/);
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
