# Contributing to Feedbackland

## Local development

Use Node.js 24 and a Docker engine with Compose v2.24.4 or newer. Use an
isolated checkout with no hosted credentials. The example database listens
on loopback and uses a separate development volume.

```sh
npm ci
npm run build -w feedbackland-react
docker compose -f compose.dev.yml up -d --wait
```

Create a private `.env.local` with the following line. Adjust the port if you
set `FEEDBACKLAND_DEV_DB_PORT`. Never reuse this example password publicly.

```dotenv
DATABASE_URL=postgres://postgres:feedbackland@localhost:5432/feedbackland
```

Run `npm run dev`, open the printed URL and use the setup code from the
private server log. Boot applies migrations. Stop development with Ctrl+C
and `docker compose -f compose.dev.yml stop`. The app needs an explicit
database URL when run outside Compose.

## Schema and verification

- After changing the schema, boot a fresh disposable database. Run
  `npm run db:codegen` against that migrated database and review the diff
  in `db/schema.ts`. Check with `npm run db:codegen -- --verify`.
- After changing auth options, run `npm run db:auth-ddl` against a **second,
  empty database** using a private environment override. Compare the output
  with the pinned auth DDL in `db/migrations/0001_init.ts` and check with
  `npm run db:auth-ddl -- --verify`. Preserve the upgrade path for existing
  databases with new migrations.
- Run `npm run typecheck` and `npm run lint`. Check deployment files with
  `sh ci/validate-deployments.sh` on Linux AMD64.
- Use the [clean checkout recipe](SELFHOSTING.md#contributor-verification)
  for cumulative browser and recovery tests. Leave all real keys and dotenv
  files out. The recovery tests need Bash, GNU utilities, `age` and
  `age-keygen`. The CI runner includes them. Use a Docker host with
  working per-container memory accounting for the backfill measurement.
- To isolate drawer auth after building the same test image, run
  `node --conditions=react-server --import tsx scripts/drawer-auth-check.ts --image feedbackland:ci --artifacts artifacts/self-hosting/drawer`.
  Treat local artifacts as private until reviewed for sensitive content.

## Release checklist

This branch builds local images for verification. Keep the
[release dependency](docs/superpowers/plans/2026-10-18-self-hosted-single-tenant-implementation-plan.md#release-dependency-before-p14)
in force. The candidate version in the source tree reserves a version number.
It says nothing about tag or registry availability.

1. Complete the [acceptance plan](docs/superpowers/plans/2026-10-18-self-hosted-single-tenant-implementation-plan.md)
   through the relevant phase on the exact candidate. Check advisories for
   pinned dependencies and confirm the supported PostgreSQL and pgvector
   matrix against [upstream support](https://www.postgresql.org/support/versioning/).
2. Record Google and Microsoft sign-in on real target browsers including
   the drawer handoff. Run `curl -sI` on each provider's public sign-in page
   and record only the `Cross-Origin-Opener-Policy*` headers and date. Verify
   the handoff even if the opener is isolated. Never record authorization URLs,
   cookies, codes or tokens.
3. Check the separately authorized [provider evidence](docs/superpowers/reviews/2026-11-17-p12-integration-evidence.md),
   including the real 768-dimensional embedding response and its source
   eligibility. Run `node ci/measurement-source.mjs <full-measurement-commit>`
   and repeat the measured check on the exact image after every promotion.
   No push or test run authorizes paid measurement.
4. Verify the encrypted restore and rollback drill. State in the release notes
   whether every migration is backward-compatible with the previous version.
   Describe any required outage, backup and recovery steps.
5. The release owner must verify tag and package version equality, approved
   source, CI results, native child identities, SBOM, provenance and
   keyless signature. Before the first RC, record the private edge build and
   the separate owner decision on public package visibility. An RC gets only
   its exact tag. Never replace a published version. Validate anonymous pulls
   and the real installation targets before announcing support.

## Publishing the server

The [release workflow](.github/workflows/release.yml) handles pushes to
`main`, server version tags and a private bootstrap tag in this repository.
For pre-merge releases follow the [PR #10 procedure](deploy/releases/README.md)
including the special branch and tag rulesets. Before the first such
push, configure the [GitHub environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
named `server-release` with release-owner reviewers. The YAML references
that environment but cannot install its approval rules. Keep #10 open.

Git tags use the `server-v` prefix. The [historical v1.0.0 release](https://github.com/feedbackland/feedbackland/releases/tag/v1.0.0)
and the older product's v2 tags stay intact. Container tags omit the prefix.

Before the first release, a repository administrator can provision **missing**
environments from a reviewed checkout using `node ci/release-environment.mjs server --create`
and `node ci/release-environment.mjs widget --create` with an authenticated
GitHub CLI. The commands leave existing environments alone. They request
review by the recorded release owners, prevent self-review and allow only
`main`, `server-v*` and `server-pr10-edge-*` tags for the server, or `feedbackland-react@*` tags
for the widget. Confirm in repository settings, disable administrator
bypass and protect tag creation. Omit `--create` to check reviewer identities,
self-review prevention, administrator bypass and allowed refs without changing anything. Repeat the checks after changing
ownership or access. See [GitHub's environment API](https://docs.github.com/en/rest/deployments/environments).

Both release workflows run a fresh [npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit/)
on the server and widget lockfile before any publication job. Resolve reported
advisories and rerun acceptance on the updated lockfile. An unavailable
registry also stops the release. Separately verify that Dependabot security
updates are enabled in repository settings. The [Dependabot configuration](.github/dependabot.yml)
covers the shared npm lockfile. Its [zero limit for version updates](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#open-pull-requests-limit)
leaves security updates under their separate limit.

The [guard](ci/release-source.mjs) normally requires `main` ancestry and a
passing `ci.yml` push run on that commit on `main`. The only exception
requires the exact protected PR #10 head, both passing acceptance runs,
a matching owner review and a separate deployment approval. The two
native builds use the PR's verification script and upload
their OCI manifests by digest. Before tagging, the publisher assembles the
index and uses keyless cosign to sign it and verify the workflow identity.
Review the `server-release-<commit>` artifact for the index, child digests,
build identities, signature result and tags. Record the evidence before
the artifact expires. Never upload secrets or full database dumps.

- A current `main` push gets `:edge` only. Confirm the new package is
  private. Changing visibility is a separate irreversible owner action.
- A matching `server-vX.Y.Z-rc.N` tag gets the exact RC tag only.
- A matching `server-vX.Y.Z` tag gets the exact version, plus minor, major and
  `latest` aliases where that release is the newest stable version. The
  job verifies an anonymous pull with an empty Docker configuration.
  If a release was interrupted, check the existing digests first. The
  workflow refuses to replace an exact version.

## Lifecycle verification

Acceptance uses the [same pinned Playwright browsers](ci/phase-six-runner.Dockerfile)
for the widget, development boot, native cutover, target installations and
the cumulative suite. The [development and native test launcher](ci/browser-harness.sh)
needs the disposable Linux runner's Docker socket and loopback network.
Only the development server needs to write to the checkout. The separate
widget consumer has no Docker socket. Local lifecycle runs use the host's
Playwright installation.

The AMD64 acceptance job runs `bash ci/lifecycle.sh` after inspecting its
native image. It registers the empty `9999_v3_probe` table in a temporary
archive. Never publish that image. The test persists a board and post, drains
both replicas at each switch, exercises stalled recovery forms in both
directions, verifies the migration ledger and checks the rollback warning.
Each switch checks the stored post, an anonymous list response and the visible
card with the original ID in a new browser context.
Until the first public candidate exists the output says `rehearsal`.

To enable the published check, review the server-release workflow's
`release-record.json` against its tag, signed index, children and provenance.
Store that exact file in `deploy/releases/1.0.0-rc.1.json` and preserve it
through all subsequent releases. CI checks the public tag, signing identity,
index, AMD64 configuration and running build. A mismatch fails the job.
Record the published run link in the release log. Never replace the baseline
with a subsequent candidate. Release fixes as a new numbered candidate.
Follow [the rollback instructions](SELFHOSTING.md) and restore a verified
backup if changes are incompatible. The empty probe is additive only.

## React widget

Run `npm run build -w feedbackland-react`, `npx playwright install chromium`
and `node --import tsx ci/widget-consumer.mjs` to test the packed package in
clean apps. The test checks the package repository, rehearses the publish
command offline with scripts disabled and prints the archive's SHA-512
integrity. The cumulative gate embeds the packed widget against the actual
board. It compares the drawer, email, social and Helmet hosts on Chromium,
Firefox and WebKit against the clean React installs. Each successful attempt
uploads a one-line `widget-v5-N.txt` receipt containing that integrity value.
Repeat both checks on the final candidate, including the manual provider
and Safari checks in the release checklist.

The [consumer](ci/widget-consumer.mjs) renders the drawer and popover
triggers on Node with React 17, 18 and 19. In Chromium it checks hydration,
actual drawer close clicks at desktop and phone widths, and an unsent
popover draft across a change of width. It type-checks both Bundler and
NodeNext consumers. The Node entry uses CommonJS resolution for React
17's JSX runtime. Browser builds use the ES module.

To repeat the full browser check used on pushes and pull requests, run
`npx playwright install --with-deps chromium firefox webkit` and then
`node --import tsx ci/widget-consumer.mjs --all-browsers`. The engines
share the same archive, installed dependencies and server-rendered HTML.
CI uses the [pinned Playwright image](ci/phase-six-runner.Dockerfile)
for both packed widget and retirement tests. The browser job has a read-only
checkout. Keep the image and lockfile versions aligned. Check keyboard
opening, focus inside the board, Escape, return to the trigger and draft
preservation on a real device before release.
The release job repeats the Chromium check on the verified package using
the same image. Protected pushes marked `[public-checks]` also rehearse
this step after the cumulative suite. The [rehearsal](ci/rehearse-widget.sh)
compares the new package to that run's V5 receipt, reports both digests
and leaves the package on the disposable runner. It never uploads to npm.
The real tag workflow requires the independent release guard and the
protected publication environment.

To reproduce a [receipt](docs/superpowers/reviews/2026-12-22-pr10-release-rehearsals.md#packed-widget-in-server-rendered-apps),
use a clean checkout and `npm ci` inside it with the workflow's Node and npm
versions. Tar file modes and generated module path comments affect the
checksum. A different file creation mask or a symlink to another checkout's
dependencies can change it. Investigate any discrepancy before releasing.
Always compare the unmodified archive.

After the stable server release, check in its reviewed release record and
verify an anonymous pull of the major alias. Follow the [approval procedure](deploy/releases/README.md)
before tagging `feedbackland-react@3.0.0`. Keep the GitHub-hosted publish job
on npm 11.5.1 or later. Require owner review and restrict the environment to
protected widget tags. Only this job receives OIDC access.

Immediately before the approved tag, the package owner checks the
[npm Settings page](https://www.npmjs.com/package/feedbackland-react/access).
Require two-factor authentication and disallow bypass tokens. Check that the
only trusted publisher is GitHub Actions for `feedbackland/feedbackland`,
`release-widget.yml` and `widget-release`. Expect `npm publish` and its staged
permission, with no dist-tag management. The sidebar can still show the older
2.x repository. Compare the **Trusted Publisher** fields with the new package.

For a repeatable read-only check, use a signed-in owner session locally
with [npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust/).
Keep the raw result private.

```sh
npm trust list feedbackland-react --json --registry=https://registry.npmjs.org | node ci/widget-publisher.mjs
```

The CLI omits status, expiry and publishing access. Confirm those on the
page and record the time privately. A new publisher [expires after two days](https://docs.npmjs.com/trusted-publishers/#trusted-publisher-configuration-expiry)
without a successful trusted publish. If it expires, delete only the expired
entry and recreate it with these fields when the release is ready. Recheck
the saved configuration. Do not stage a version or publish early to keep a
configuration alive.

Set the npm homepage to the widget README on the matching
`feedbackland-react@X.Y.Z` tag at each version bump. While #10 is open,
`main` still explains the hosted client. The package check and the public
registry check verify the homepage, issue tracker and repository. Follow
the [installation guide sequence](deploy/retirement/RUNBOOK.md#stable-release)
before tagging the first stable server and widget.

On the protected #10 branch, include `[public-checks]` in a push commit
message to run the same lockfile audit as both release workflows before
building the widget. The registry check then verifies a pinned public
dependency and the signed 2.12.1 widget. It records public sign-in page status
and opener policies. Recheck unavailable pages and redirects manually.
These probes neither authenticate users nor validate a new publisher.

The same opt-in tests all pinned 2.x clients against local retirement on
Chromium, Firefox and WebKit. A separate Chromium test checks versions
2.11.0, 2.12.0 and 2.12.1 against a disposable self-hosted board using an
explicit root URL and a synthetic platform ID. It checks drawer readiness,
email signup, session persistence on reload, logout and login. It verifies
one cross-origin popover submission per version in both the UI and
PostgreSQL. The browser can only use the local widget host and test board.

The published 2.x popovers reset their status 100 ms after opening.
Enter the message normally during migration. An automated submit in the
first 100 ms can clear the acknowledgement even if a post was saved.
Check the board before retrying. The [retirement test](deploy/retirement/RUNBOOK.md)
also covers a fast submission against parking, where the endpoint holds
the 410 until after the reset.

The guard checks GitHub's SHA-256 of the raw V5 receipt for the latest
attempt. On #10 the branch and proposed merge must agree. Rerun **all** jobs
if the receipts expire. The release consumer and protected job compare the
receipt with the actual tarball's SHA-512 before publishing with provenance.
After publishing, a read-only job downloads the public archive, checks the
clean consumer's lockfile and runs [npm audit signatures](https://docs.npmjs.com/cli/v11/commands/npm-audit/#audit-signatures).
It checks the verified statements against the package, exact release run
and publishing attempt. Cosign verifies the signing workflow and commit.
If registry propagation delays verification, rerun **only the readback
job**. Never repeat a successful publish. Investigate any mismatch before
proceeding. Confirm validation in npm Settings and repeat the packed-host
smoke. Keep earlier versions available through the retirement window.
