import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

export function checkWidget({
  repo,
  event,
  ref,
  sha,
  head,
  ancestor,
  version,
  server,
}) {
  assert.equal(repo, "feedbackland/feedbackland");
  assert.equal(event, "push");
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.equal(head, sha);
  assert(ancestor, "Widget release must be in main history");
  assert.match(
    server,
    /^1\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,
    "Release the stable server first",
  );
  assert.match(version, /^3\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.equal(ref, "refs/tags/feedbackland-react@" + version);
}
if (import.meta.main) {
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8" }).trim();
  const version = (path) => JSON.parse(readFileSync(path, "utf8")).version;
  const server = version("package.json");
  const head = git("rev-parse", "HEAD");
  git("merge-base", "--is-ancestor", head, "origin/main");
  checkWidget({
    repo: process.env.GITHUB_REPOSITORY,
    event: process.env.GITHUB_EVENT_NAME,
    ref: process.env.GITHUB_REF,
    sha: process.env.GITHUB_SHA,
    head,
    ancestor: true,
    server,
    version: version("feedbackland-react/package.json"),
  });
  assert.equal(git("rev-parse", process.env.GITHUB_REF + "^{commit}"), head);
  git("merge-base", "--is-ancestor", "refs/tags/server-v" + server, head);
  const record = JSON.parse(
    readFileSync("deploy/releases/" + server + ".json", "utf8"),
  );
  assert.equal(
    git("rev-parse", "refs/tags/server-v" + server + "^{commit}"),
    record.sourceCommit,
  );
}
