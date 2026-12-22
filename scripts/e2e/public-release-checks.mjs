// Optional, read-only release rehearsal. No authorization endpoints, user
// sessions, tokens or feedbackland.com requests. Keep raw HTTP headers private.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { legacyIntegrity } from "../../ci/check-widget-release.mjs";
import { readRegistry } from "../../ci/verify-widget-registry.mjs";

function openerPolicy(initial) {
  let target = new URL(initial);
  for (let hop = 0; hop < 6; hop++) {
    // Follow only same-origin HTTPS redirects, with no cookies or credentials.
    const raw = execFileSync(
      "curl",
      [
        "-q",
        "--silent",
        "--head",
        "--proto",
        "=https",
        "--max-time",
        "20",
        "--suppress-connect-headers",
        target.href,
      ],
      { encoding: "utf8", env: { PATH: process.env.PATH } },
    );
    const [status, ...headers] = raw.trim().split(/\r?\n/);
    const code = /^HTTP\/[\d.]+ (\d{3})\b/.exec(status)?.[1];
    assert(code);
    const policies = headers.filter((h) =>
      /^cross-origin-opener-policy[^:]*:/i.test(h),
    );
    console.log(
      new Date().toISOString(),
      target.host,
      hop,
      code,
      policies.length
        ? policies
            .map((h) => h.replace(/https?:\/\/\S+/gi, "[redacted]"))
            .join(" | ")
        : "no COOP headers",
    );
    const location = headers.find((h) => /^location:/i.test(h));
    if (!code.startsWith("3") || !location) return;
    const next = new URL(location.slice(9).trim(), target);
    if (next.origin !== target.origin || next.username || next.password) return;
    target = next;
  }
}

// A fixed, dependency-free release with a public GitHub tag, npm signature,
// npm publish statement and SLSA v1 provenance. Never execute package code.
const fixture = {
  name: "nanoid",
  version: "6.0.1",
  integrity:
    "sha512-3wVS3i51pE2pi1k5FFL/95BGfVS0kSsvDVuGXHOtxox/TywUmtgq+3qiTOTbs9J7KfHaXPiN171k/A6dBnaXFw==",
  repository: "https://github.com/ai/nanoid",
  repoId: "99401299",
  ownerId: "19343",
  ref: "refs/tags/6.0.1",
  sha: "9247b6dbfe97854e6e136784ae5dde0c672d22c5",
  path: ".github/workflows/release.yml",
  run: "30806684047",
  attempt: "1",
};

for (const page of [
  "https://accounts.google.com/ServiceLogin",
  "https://login.microsoftonline.com/",
  "https://login.live.com/login.srf",
]) {
  try {
    openerPolicy(page);
  } catch {
    // A provider can refuse HEAD. Never log curl's redirect URL or headers.
    console.warn(
      new URL(page).host,
      "public HEAD unavailable, recheck manually",
    );
  }
}

readRegistry(fixture);
readRegistry(
  { name: "feedbackland-react", version: "2.12.1", integrity: legacyIntegrity },
  { signatureOnly: true },
);
