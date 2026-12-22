// Check the source install during preparation and the actual public links
// after the owner has recorded both deployment targets. No network access.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { branch } from "./release-rules.mjs";
import { verifyRecord } from "./check-release-record.mjs";

const render =
  "https://render.com/deploy?repo=https://github.com/feedbackland/feedbackland/tree/render-v1";
const buttons =
  /(?:render\.com\/deploy|railway\.(?:com|app)\/(?:new(?:\/template)?|deploy|template))(?:[/?#][^\s"'<>)]+)?/gi;
const railway =
  /^https:\/\/railway\.com\/(?:new\/template|deploy)\/[A-Za-z0-9_-]+$/;
const read = (file) => readFileSync(file, "utf8").replaceAll("\r\n", "\n");

export function checkInstallationDocs({
  readme,
  guide,
  targets,
  version,
  record,
  published = false,
}) {
  const hasRecord = record !== null;
  const stable = /^1\.\d+\.\d+$/.test(version) && hasRecord;
  if (stable) {
    verifyRecord(version, record, {
      schemaVersion: 2,
      mediaType: "application/vnd.oci.image.index.v1+json",
      manifests: record.children.flatMap((child) => child.manifests),
    });
  }
  const firstStable = version === "1.0.0";
  if (firstStable)
    assert.match(
      guide,
      /^## Run it with Docker$/m,
      "Preserve the parking link",
    );
  for (const doc of [readme, guide]) {
    const install = doc.match(/```bash\n([\s\S]*?)\n```/)?.[1];
    assert(install, "Document the first installation command");
    const clone = install.match(
      /^git clone (?:--branch ([\w.-]+) )?https:\/\/github\.com\/feedbackland\/feedbackland\.git\ncd feedbackland\n/,
    );
    assert(clone, "Start with the Feedbackland checkout");
    // The default branch still contains the hosted service until #10 merges.
    // The tag itself needs self-contained source instructions. The next
    // revision records the signed image, before the first widget tag.
    if (/^1\.0\.0-rc\./.test(version)) assert.equal(clone[1], branch);
    if (firstStable) {
      assert.equal(clone[1], "server-v1.0.0");
      if (stable)
        assert.match(
          install.slice(clone[0].length),
          /^docker compose pull && docker compose up -d(?: --wait)?$/,
          "Document the published image before tagging widget 3.0.0",
        );
    }
    const tag = install.match(/^docker build --tag ([\w:-]+) \.$/m)?.[1];
    if (tag) {
      assert(
        install.includes(
          "FEEDBACKLAND_IMAGE=" +
            tag +
            " docker compose -p feedbackland-demo up",
        ),
      );
    } else {
      assert(stable, "Public installation requires a recorded stable server");
      assert.match(
        install,
        /^docker compose pull && docker compose up -d(?: --wait)?$/m,
      );
    }
    if (!stable) assert.doesNotMatch(doc, /docker compose pull/);
  }

  // Publication of the server precedes the widget and the two public
  // templates. Do not require links on the commit used for the server tag.
  const entries = [...targets.matchAll(/^Public Railway template: (.+)$/gm)];
  const links = readme.match(buttons) ?? [];
  if (!published && entries.length === 0 && links.length === 0) {
    assert.doesNotMatch(guide, buttons, "Unrecorded deployment link");
    return firstStable && stable ? "image" : "source";
  }
  assert(stable, "Deployment buttons require a recorded stable server");
  assert.equal(entries.length, 1, "Record exactly one public Railway template");
  const template = entries[0][1];
  assert.match(
    template,
    railway,
    "Use the canonical public Railway template URL",
  );
  assert.doesNotMatch(targets, /Pending both walks/);
  const renderButton =
    "[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](" +
    render +
    ")";
  const railwayButton =
    "[![Deploy on Railway](https://railway.com/button.svg)](" + template + ")";
  const first = Math.min(
    readme.indexOf(renderButton),
    readme.indexOf(railwayButton),
  );
  assert(
    first >= 0,
    "Use the frozen Render branch and the recorded Railway button",
  );
  const preceding = readme.slice(0, first).split(/\n## /).at(-1);
  assert.match(
    preceding,
    /\b(costs?|prices?|pricing|billing)\b/i,
    "Disclose costs before the buttons",
  );
  assert.match(
    preceding,
    /\bbackups?\b/i,
    "Disclose backup limitations before the buttons",
  );
  assert.deepEqual(
    links.sort(),
    [render, template].map((s) => s.slice(8)).sort(),
    "Unexpected deployment link",
  );
  assert.doesNotMatch(
    guide,
    buttons,
    "Link the guide to the README buttons instead of duplicating them",
  );
  return "published";
}

export function installedDocs(published = false) {
  const version = JSON.parse(read("package.json")).version;
  assert.match(version, /^1\.\d+\.\d+(-rc\.[1-9]\d*)?$/);
  const path = "deploy/releases/" + version + ".json";
  return checkInstallationDocs({
    readme: read("README.md"),
    guide: read("SELFHOSTING.md"),
    targets: read("deploy/TARGETS.md"),
    version,
    record: existsSync(path) ? JSON.parse(read(path)) : null,
    published,
  });
}
if (import.meta.main) {
  assert.deepEqual(process.argv.slice(2), ["--published"]);
  console.log(
    "Verified " + installedDocs(true) + " installation documentation",
  );
}
