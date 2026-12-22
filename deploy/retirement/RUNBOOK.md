# Hosted shutdown and release checklist

Approval, customer records and release credentials stay outside git. Record
owner, backup owner, UTC timestamps, outcomes and non-sensitive evidence
references in [RECORD.md](RECORD.md). The hosted operator has deferred
signup closure. Branch checks run the parking origin on loopback and
exercise the pinned 2.12.1 browser module offline. They cannot deploy it.

To repeat the [legacy widget check](../../ci/legacy-widget.mjs) locally,
install Chromium through Playwright and run the following in a clean checkout
after `npm ci`. The test checks the registry archive against a fixed SHA-512
before loading the browser module. No customer site or hosted API is needed.

```sh
(
  set -eu
  archive=$(mktemp)
  trap 'rm -f "$archive"' EXIT
  curl -fsS --max-time 60 https://registry.npmjs.org/feedbackland-react/-/feedbackland-react-2.12.1.tgz -o "$archive"
  node ci/retirement-check.mjs "$archive"
)
```

For the full historical check and the later `--retired` check, install all
three Playwright engines. The regular single-archive check needs only Chromium.

```sh
npx playwright install --with-deps chromium firefox webkit
node ci/retirement-check.mjs --all-2x
```

In each browser, the check first loads a local iframe and sends a real
cross-origin request over loopback. The server must see the OPTIONS
preflight and one credential-free POST. The browser must read the 410
and its JSON error.

It reads public npm metadata and tarballs from the fixed registry. It checks
the [inventory](../../ci/retirement-inventory.mjs) of 188 pre-3 versions
and their SHA-512 values before loading any widget. It then tests all 25
published 2.x clients against local parking in Chromium, Firefox and WebKit.
All three use the same bundle for each version. The browser test fulfills
fixture requests locally, blocks other requests and sends proxy fallbacks
to the loopback server, which refuses tunnels. Chromium also uses offline
mode. Firefox refuses even a local fixture navigation in that mode.
A protected integration push marked `[public-checks]` runs this check too.
Review any new, removed or changed release before updating the inventory.
Keep the original tarball checks and verify npm signatures independently.

The published 2.x popovers schedule a reset 100 ms after opening. A fast
submission can show an error briefly and then leave a form that looks
unsent. The [parking server](parking/server.mjs) drains the body immediately
and holds only the feedback POST response for 150 ms. Preserve this delay
through the proxy. Avoid an immediate edge-generated 410 or cached reply.
Keep OPTIONS immediate. After retirement, submit synthetic text on the live
test host. Verify one readable 410 and a persistent failure message.

## Before notice

1. Confirm the serving hosted revision is still `be7fada388232effaf5ec11e4f41ea4bcff3f494`.
   Inspect changes if it differs. After the owner schedules the freeze, run
   `node ci/hosted-freeze.mjs /private/new-overlay` from a full clone.
   Copy those three replacements over a separate clean checkout of that
   hosted revision only. Keep the two applications and databases isolated.
2. Build the hosted checkout and use a private preview with test data.
   Confirm direct and deep links show closure, old forms can neither create
   nor claim a board, and existing board administrators and visitors still
   sign in and post. Check the existing unclaimed boards with their owners
   before disabling claims. Deploy the reviewed hosted patch manually with
   Git integration still disconnected. Verify closure and availability again.
3. Send the approved notice privately to each affected owner. Give the
   export request channel, verification process, delivery format, deadline,
   retention period and shutdown time. Allow at least 30 calendar days from
   actual delivery to **both** deadlines. Extend them for late deliveries.
   Track bounces, acknowledgements, requests, verified authority, encrypted
   delivery, expiration and deletion privately. Do not copy any hosted data
   into a fresh self-hosted installation.

## Stable release

Only after all candidate gates and the release-owner decision, review the
stable version change to `1.0.0`, its lockfile, release notes, breaking changes
and rollback plan. Repeat cumulative acceptance and sign off the exact
revision. Follow the [publication rules](../../CONTRIBUTING.md) and the
[guarded exception](../releases/README.md) while #10 is open. The exception
preserves the P00 notice and export requirements for stable publication.

While #10 is open, the repository's default branch still describes the
hosted service. Prepare both installation guides for the stable server tag.
In their first `git clone` command, change the branch argument to
`--branch server-v1.0.0`. Keep the source build on the tag commit and
explain that the command works once the tag exists. Preserve the
[Docker section](../../SELFHOSTING.md#run-it-with-docker).

1. Publish the signed server tag `server-v1.0.0`. Store the reviewed release record
   at `deploy/releases/1.0.0.json`. Check the immutable version, moving aliases,
   both native children, SBOM, provenance and an anonymous pull of `:1`.
   In the record commit, keep the same tagged checkout, then `cd feedbackland`
   and `docker compose pull && docker compose up -d --wait` in both guides.
   Update PowerShell, project names, overrides and deployment status too.
   Rehearse the exact commands with a new directory and empty database.
2. Publish `feedbackland-react@3.0.0` using the protected workflow. Verify
   the public package, integrity and provenance. Repeat the packed-host smoke.
   Check the npm homepage against the tagged widget README and open the
   parking installation link in a signed-out browser. The widget tag captures
   the updated guide after the signed server record. Both links must show
   the self-hosted instructions without relying on `main`.
3. Freeze and protect `render-v1` with the reviewed root Blueprint. Publish
   the reviewed Railway template on `:1` with automatic updates disabled.
   Record the [public links](../TARGETS.md#public-links). Add the cost and
   backup disclosures **before** the two README buttons. Run
   `node ci/installation-docs.mjs --published` and repeat the
   [walkthrough](../TARGETS.md) through those public links.
4. Only when the grace period and exports are complete, stop hosted writes,
   finish the last verified deliveries and obtain the recorded retirement
   approval. Deprecate the legacy widget range from the owner account using
   the [approved message](../../docs/superpowers/specs/2026-09-13-self-hosted-single-tenant-design.md#0--retiring-the-hosted-product).
   The approved range covers **all** pre-3 versions. Run
   `node ci/retirement-check.mjs --retired "$RELEASE_SHA512"` with the full
   `sha512-…` integrity value of the verified **3.0.0** archive. This read-only
   check requires the exact notice on each older release, no deprecation
   on any newer release, an unchanged 3.0.0 archive and a current self-hosted
   `latest` tag. The local browser checks still require a live follow-up.
5. Serve only `parking/` with Node 24 via `node server.mjs` behind TLS on
   the apex, wildcard and API hosts. Forward the original Host. Preserve
   framing and CORS. Remove old routes, rewrites, cookies, service credentials,
   stale deployment aliases and caches. Confirm valid certificates, a real
   2.x drawer ready message, a readable HTTP 410 from its popover and HTTP
   204 preflight. Check the deep links, tagged installation guide and
   repository link in a browser.
6. Verify private export retention and backup custody before deletion.
   Revoke hosted service keys and delete the retired Firebase project,
   Supabase images bucket and database project only after separate owner
   confirmation of the exact resources. Remove retired environment variables,
   stored credentials and recovery copies according to retention policy.
   Verify revocation without logging secrets. Remove the obsolete hosted CLI
   ignore entry only once its local state has been removed privately.

Use the [continuing ownership record](RECORD.md#continuing-ownership) at
cutover and each October 1. Confirm domain renewal, wildcard TLS, DNS,
parking and billing, the independent npm contact, backup access and
succession. Repeat the legacy API, CORS and widget tests in step 5 and
record the actual results. Keep credentials and billing details private.
