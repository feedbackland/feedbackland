import assert from "node:assert/strict";
import { readFile, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { command } from "./run";
import { verifyMeasurementSource } from "../ai-calibration-evidence";
import { observeStreamFrame, type ModelWireState } from "../../lib/llm/fetch";

async function documentedInstall() {
  const read = (name: string) =>
    readFile(name, "utf8").then((text) => text.replaceAll("\r\n", "\n"));
  const [readme, guide, widget, workflow, compose, lock, installed] =
    await Promise.all(
      [
        "README.md",
        "SELFHOSTING.md",
        "feedbackland-react/README.md",
        ".github/workflows/ci.yml",
        "compose.yml",
        "package-lock.json",
        "node_modules/feedbackland-react-published-v2/package.json",
      ].map(read),
    );
  const pkg = JSON.parse(installed);
  for (const doc of [readme, guide]) {
    const install = doc.match(/```bash\n([\s\S]*?)\n```/)![1];
    const tag = install.match(/^docker build --tag ([\w:-]+) \.$/m)?.[1];
    assert(
      tag &&
        install.includes(
          "FEEDBACKLAND_IMAGE=" +
            tag +
            " docker compose -p feedbackland-demo up",
        ),
    );
    assert.match(
      install,
      /git clone .*feedbackland\/feedbackland\.git\ncd feedbackland\n/,
    );
    assert.doesNotMatch(doc, /render\.com\/deploy|docker compose pull/);
    assert(compose.includes("${FEEDBACKLAND_IMAGE:"));
  }
  const recipe = (s: string) =>
    s.match(/npm run verify -- --phase \S+ --image \S+/)?.[0];
  assert(recipe(workflow)?.includes("--phase 6 --image"));
  assert.equal(recipe(guide), recipe(workflow));
  const verification = [...guide.matchAll(/```bash\n([\s\S]*?)\n```/g)]
    .map(([, block]) => block.split("\n"))
    .find((lines) => lines.some((line) => line.startsWith("npm run verify ")));
  assert(verification);
  assert.equal(verification[0], 'export SOURCE_COMMIT="$(git rev-parse HEAD)"');
  const buildImage =
    'docker build --build-arg SOURCE_COMMIT="$SOURCE_COMMIT" --tag feedbackland:ci .';
  assert(verification.includes(buildImage) && workflow.includes(buildImage));
  for (const flag of ["--calibration-report", "--calibration-approval"])
    assert(guide.includes(flag));
  assert(readme.includes("generate insight reports"));
  const locked = JSON.parse(lock).packages;
  for (const [name, min] of Object.entries({
    next: "16.4.5",
    "better-auth": "1.7.7",
    dompurify: "3.5.1",
    "sanitize-html": "2.18.2",
    "image-size": "2.3.0",
  })) {
    const version = locked["node_modules/" + name].version;
    assert(
      /^\d+\.\d+\.\d+$/.test(version) &&
        version.localeCompare(min, "en", { numeric: true }) >= 0,
      "Known affected version of " + name,
    );
  }
  for (const name of ["@better-auth/core", "@better-auth/kysely-adapter"])
    assert.equal(
      locked["node_modules/" + name].version,
      locked["node_modules/better-auth"].version,
    );
  for (const doc of [readme, widget]) {
    assert(doc.includes("npm install feedbackland-react@" + pkg.version));
    const code = doc.match(/```tsx\n([\s\S]*?)\n```/)![1];
    assert.match(code, /<FeedbackButton [^>]+widget="popover"/);
    assert.match(code, /<FeedbackButton [^>\n]+url="[^"]+" \/>/);
    const dir = await mkdtemp(resolve("node_modules/.widget-contract-"));
    try {
      await writeFile(
        join(dir, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            module: "ESNext",
            moduleResolution: "Bundler",
            jsx: "react-jsx",
            strict: true,
            skipLibCheck: true,
            noEmit: true,
            types: ["react"],
            paths: {
              "feedbackland-react": [
                resolve(
                  "node_modules/feedbackland-react-published-v2",
                  pkg.types,
                ),
              ],
            },
          },
          files: ["example.tsx"],
        }),
      );
      const compile = async (snippet: string) => {
        await writeFile(join(dir, "example.tsx"), snippet);
        return command(process.execPath, [
          resolve("node_modules/typescript/bin/tsc"),
          "-p",
          dir,
        ]);
      };
      await compile(code);
      await assert.rejects(
        compile(code.replaceAll('platformId=""', "")),
        /platformId/,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

async function sourceIdentity() {
  const dir = await mkdtemp(join(tmpdir(), "feedbackland-provenance-"));
  const git = (...args: string[]) => command("git", ["-C", dir, ...args]);
  const commit = async (path: string) => {
    const dest = join(dir, path);
    await mkdir(join(dest, ".."), { recursive: true });
    await writeFile(dest, "fixture\n");
    await git("add", path);
    await git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "fixture",
    );
    return git("rev-parse", "HEAD");
  };
  try {
    await git("init", "-q");
    const start = await commit("package.json");
    await verifyMeasurementSource(
      start,
      await commit("docs/reviews/evidence.md"),
      dir,
    );
    for (const file of [
      "queries/content-write.ts",
      "lib/llm/defaults.ts",
      "Dockerfile",
      "scripts/fixtures/labels.json",
      "new-caller.ts",
    ]) {
      const before = await git("rev-parse", "HEAD");
      await assert.rejects(
        verifyMeasurementSource(before, await commit(file), dir),
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function candidateContracts() {
  await documentedInstall();
  await sourceIdentity();
  const wire: ModelWireState = {
    capability: "chat",
    signal: new AbortController().signal,
    usage: {},
  };
  observeStreamFrame(wire, {
    error: {
      metadata: {
        model_slug: "fixture/model",
        provider_name: "Fixture",
        flagged_input: "private",
      },
    },
  });
  assert.deepEqual(wire.receipt, {
    model: "fixture/model",
    provider: "Fixture",
    byok: null,
  });
  for (const [flag, expected] of [
    [false, false],
    [undefined, false],
    [true, true],
    [false, true],
  ] as const) {
    observeStreamFrame(wire, { usage: { is_byok: flag } });
    assert.equal(wire.receipt!.byok, expected);
  }
}
