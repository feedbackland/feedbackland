import { installedDocs } from "../../ci/installation-docs.mjs";
import assert from "node:assert/strict";
import { readFile, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { command } from "./run";
import { buildPlaygroundSnippet } from "../../lib/widget-snippets";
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
        "feedbackland-react/package.json",
      ].map(read),
    );
  const pkg = JSON.parse(installed);
  installedDocs();
  assert(compose.includes("${FEEDBACKLAND_IMAGE:"));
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
    "node-html-parser": "9.0.20",
    "css-what": "8.1.0",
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
    assert.equal(pkg.version.split(".")[0], "3");
    assert(doc.includes("npm install feedbackland-react@^3"));
    const code = doc.match(/```tsx\n([\s\S]*?)\n```/)![1];
    assert.match(code, /<FeedbackButton [^>]+widget="popover"/);
    assert.match(code, /<FeedbackButton [^>\n]*url="[^"]+" \/>/);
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
              "feedbackland-react": [resolve("feedbackland-react", pkg.types)],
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
      await assert.rejects(compile(code.replace(/url="[^"]+"/g, "")), /url/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

async function playgroundExamples() {
  const examples = [
    "Send",
    'Save "A" & B',
    "C:\\board",
    "Tabs\tgo",
    "\\",
    "Send <memo>",
    "a\nb",
    "A\\line\\docs",
    "Line\\n",
    "Répondre 👍",
  ].map((text) => ({
    url: "https://board.example.test",
    widget: "popover" as const,
    text,
    variant: "outline" as const,
    size: "sm" as const,
    className: text,
  }));
  // Compile the actual TSX. Quoted JSX attributes do not decode JS escapes.
  const dir = await mkdtemp(resolve("node_modules/.widget-contract-"));
  try {
    const imports: string[] = [];
    const props: string[] = [];
    for (const [i, example] of examples.entries()) {
      await writeFile(
        join(dir, `case-${i}.tsx`),
        'import React from "react";\n' + buildPlaygroundSnippet(example),
      );
      imports.push(`import { GiveFeedback as Demo${i} } from "./case-${i}";`);
      props.push(`Demo${i}().props`);
    }
    const entry = join(dir, "render.tsx");
    await writeFile(
      entry,
      [...imports, `console.log(JSON.stringify([${props.join(",")}]))`].join(
        "\n",
      ),
    );
    const result = await command(process.execPath, ["--import", "tsx", entry]);
    assert.deepEqual(JSON.parse(result), examples);
  } finally {
    await rm(dir, { recursive: true, force: true });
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
  await playgroundExamples();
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
