# P13 operations checks on PR #10

December 22, 2026. Keep [PR #10](https://github.com/feedbackland/feedbackland/pull/10)
open. The [plan](../plans/2026-10-18-self-hosted-single-tenant-implementation-plan.md#p13--production-packaging-and-operations-phase-7-machinery)
allows independent preparation while P12 is open. The root package reserves
`1.0.0-rc.1` for the server. No image, release or one-click target was published.

## What was exercised locally

- The opt-in backup service rejected 18 malformed interval and retention
  values. A second writer and a custom database URL were rejected. Failed
  dumps, unreadable archives, rename failures and an offline database kept
  the last good point. A successful rotation with keep count 1 preserved
  the separate manual file. The dump mode was 0600.
- A disposable board on PostgreSQL 17 contained an administrator, post,
  image and an encrypted synthetic key with AI disabled. An age round trip
  recovered the archive and injected secret. A new PostgreSQL 18 volume
  restored the board. The stopped PG17 volume was started for a rollback
  rehearsal and stopped again before app traffic. Login, exact search and
  image hashes passed. The first scheduled PG18 dump restored on a third
  cluster. Intentional rotation revoked pending sessions, resets, handoffs
  and invites. The password still worked and the stored key needed reconnection.
- The local interval from the beginning of packing through the restored
  board checks, including the rollback rehearsal, was 41.461 seconds on a
  small fixture using the earlier `c32bf82b` app image. A separate encrypted
  test transfer over loopback SSH verified the destination checksum,
  duplicate refusal and decryption. Injected copy and checksum failures
  preserved earlier bytes. These timings do not establish off-site recovery
  objectives. The [separate drill below](#neon-and-off-host-recovery)
  used a Neon-managed host.
- Strict kubeconform validation against Kubernetes 1.34.0 passed all seven
  resources across the template, both architecture renderings and optional
  Ingress. The template checks reject a missing, invalid or ambiguous child
  and compare both Render definitions and the Railway settings.
- A local provider fixture indexed 64 to 192 of the 1,000 seeded posts during
  the primary browser journey. The local Docker engine had no cgroup driver.
  Its memory readings are unusable. CI requires per-container accounting
  and records concurrent samples as `P13_BACKFILL`.
- Chromium exercised two independent local standalone builds with two
  replicas per build. The relay alternated 26 React Server Component requests.
  Both stale forms cleared credentials without submitting. A late setup action
  carrying the old build identity was rejected. Fresh setup and administrator
  recovery succeeded. The embedded drawer retained its query after reload.
  These were development images assembled locally for the drill. Native child
  digests and attestations must come from the separate CI builds.
- A clean install, TypeScript verification and production build succeeded.
  The cumulative gate continues to check schema generation and auth DDL.
  Read the PR checks for results on the actual candidate commit and its
  proposed merge. Recheck both after changes.

## Supported versions and generated credentials

On December 22, 2026 the [PostgreSQL support table](https://www.postgresql.org/support/versioning/)
listed majors 15 through 19. [pgvector](https://github.com/pgvector/pgvector#installation)
requires 15 or newer. The test matrix covers 15 and 18 and uses 17 as
the source of the major upgrade. Test other combinations before relying
on them. Recheck both tables at release time.

[Render](https://render.com/docs/blueprint-spec)
documents a 256-bit base64 value for a fresh generated variable.
[Railway](https://docs.railway.com/templates/create) accepts a length
and alphabet for each generated secret. The template requests 64 hex
digits. Test that each platform's actual setup value decodes to 32 bytes
and completes setup on a disposable board. Do not retain the value.

## Required delivery evidence

The native jobs verify OCI child/config digests, the Next build and
deployment IDs, the action manifest hash, provenance and SBOM subject.
Each writes only a public identity record. The AMD64 job loads the verified
blobs, checks Docker's image ID against the config digest, alternates requests
between identical replicas and exercises stop/start using an independent
rebuild. The comparison job checks that both native builds came from one
source tree and have distinct identities. No job in the PR workflow writes
to a registry. These records cover local build outputs only. A local
image name gives BuildKit a subject for each attestation. The comparison
job archives the verified index and both child records as `p13-distribution`.

The cumulative browser test also stops both replicas, encrypts and restores
the board and integration inventory, and restarts on a fresh database.
It checks the existing administrator session on both replicas before the
mail-reset and three-browser sign-in tests. These services use test accounts
and controlled endpoints. See the latest PR checks for the result.

The [release checklist](../../../CONTRIBUTING.md#publishing-the-server)
describes the separate production workflow. Offline tests exercise branch,
repository, ancestry, version, tag and permission checks. Local OCI copying
preserved the digest in a separate layout. Actual registry upload, keyless
signing, visibility and anonymous pulls still require authorized release
evidence.

Keep live platform settings and release-owner steps open.
The [release dependency](../plans/2026-10-18-self-hosted-single-tenant-implementation-plan.md#release-dependency-before-p14)
still applies. The operator deferred P00 and has paused paid P12 work.

## Neon and off-host recovery

On December 22, 2026 the [operator job](https://github.com/feedbackland/feedbackland/actions/runs/51061990858/job/157660395989)
passed on PR revision `13d703134e4daf0a1a06ed127bc6b2114edd88de`. The
[unpublished AMD64 record](https://github.com/feedbackland/feedbackland/actions/runs/51061990858/artifacts/17549287987)
matches the Docker configuration digest `sha256:7b2927e35f1cea95db98b1e3ca65d8b1fe471584079674844d11b33001227db7`
and application source hash `e4993cfb716dbbf234b6981c892468272f9ca1bceaf01e6ac45d352859d359f0`.
The GitHub archive matched its SHA-256, byte length, ZIP checksum and log record.
The temporary project deletion succeeded before the final receipt.

### Manual connection

The [opt-in drill](../../../ci/p13-operator.ts) provisioned a fresh
[temporary Neon project](https://neon.com/docs/reference/claimable-neon).
PostgreSQL 18.7 and pgvector 0.8.7 accepted the app migrations and setup.
The app database options required `sslmode=verify-full`. The driver negotiated
TLS 1.3 with an authorized certificate. The peer matched the actual host
and failed a wrong-host check. The test read the socket because [Neon
terminates TLS at its proxy](https://neon.com/docs/connect/connect-securely).
After a browser setup and a synthetic post, the first app container was
removed. A fresh container without a setup code served the exact post to
an anonymous browser. A separate SQL read matched the saved text and ID.

### Encrypted recovery

The two recovery sources and fresh targets ran on the GitHub runner.
The separately operated Neon host stored the encrypted bundles after
the Neon app containers were removed. The [transport](../../../ci/p13-neon.ts)
compared local and remote SHA-256 values, rejected duplicate inserts and
opened another verified TLS session to retrieve each point. Only those
returned bytes were decrypted. The age identity stayed with the controller.
Both stored hashes still matched after both restores.

All times are UTC on December 22. Point age runs from just before the dump
with writers stopped to the simulated incident before retrieval. Elapsed
time includes retrieval, decryption, restore, verification and fixture
cleanup. These are conservative timings for small synthetic boards.

| Fixture | Capture | Incident | Point age | Elapsed | Encrypted bytes | SHA-256 |
| --- | --- | --- | --- | --- | --- | --- |
| Scheduled dump | 12:57:16.408 | 12:57:19.086 | 2.678 s | 43.004 s | 93835 | `65f12e84df31ded3d10bd5ad3b0b9e262f00158e6aa6ab2b7a844e3217fb1bb8` |
| Integrations | 12:59:36.917 | 12:59:37.684 | 0.767 s | 216.637 s | 165531 | `3042e9b0b90bb829d6990a88c9f44601067337a57c26ebe9f7d055942cf32e56` |

- The scheduled backup restored from PostgreSQL 17 onto a new 18 volume.
  Checks covered rollback before writes, password access, exact search,
  the image hash, AI key recovery and rotation, and a restore of the
  first 18 backup on a third cluster.
- Both integration replicas restarted against a fresh database and the
  saved auth and provider inventory. The administrator session survived
  on both. Mailpit received one SMTP reset and reuse failed. Controlled
  OIDC sign-in ran on Chromium, Firefox and WebKit after restore.
- The transport here was managed PostgreSQL over TLS. The SSH copy test
  above was separate. A real operator still needs independent key custody,
  scheduled retention and a drill at their own data volume. These timings
  establish neither sustained retention nor 1 GiB performance. Live Google,
  Microsoft, device and deployment checks remain due.

### Repeat and interpret the test

Include `[p13-drill]` in the head commit message of a reviewed push to the
protected PR branch to request this extra test. No customer data, project
credentials or billing key are inputs. Check the AMD64 step, both source
identities, the final `P13_OPERATOR` receipt and project deletion. Ordinary
runs skip the remote step. A skipped step is not evidence of a new drill.

The [first attempt](https://github.com/feedbackland/feedbackland/actions/runs/51060443908/job/157655089523)
failed after the first restore. A clean checkout reproduced a missing
generated identity in the recovery contract process. The retry generated
and compared it before provisioning. The separate [cumulative job](https://github.com/feedbackland/feedbackland/actions/runs/51061990858/job/157660396106)
on the retry revision failed its source scan on a duplicate branch name in
a test. The test now uses the common branch policy. The scan was unchanged.
Only the operator job is cited here. Check the [current PR runs](https://github.com/feedbackland/feedbackland/pull/10/checks)
for the full acceptance result.

## Dependency audit

The source import graph included TypeScript, JavaScript and stylesheet
references. Starting from all files outside the root UI directory retained
shared UI dependencies transitively. The resulting removal list was checked
with a clean build. The comment editor imports `he`, so both it and its
types remain. The widget package is unchanged. The application uses
PostgreSQL's vector extension through SQL and still requires pgvector on the
server. The deployment checks now declare `js-yaml` directly.

### Removed files under `components/ui` (40)

- `accordion.tsx`
- `aspect-ratio.tsx`
- `breadcrumb.tsx`
- `button-group.tsx`
- `calendar.tsx`
- `carousel.tsx`
- `checkbox.tsx`
- `code-install.tsx`
- `command.tsx`
- `context-menu.tsx`
- `drawer.tsx`
- `hover-card.tsx`
- `info.tsx`
- `input-otp.tsx`
- `item.tsx`
- `kbd.tsx`
- `logos.tsx`
- `menubar.tsx`
- `minimal-tiptap/components/link/link-edit-popover.tsx`
- `minimal-tiptap/components/section/four.tsx`
- `minimal-tiptap/components/section/one.tsx`
- `minimal-tiptap/components/section/three.tsx`
- `minimal-tiptap/components/section/two.tsx`
- `minimal-tiptap/components/shortcut-key.tsx`
- `minimal-tiptap/components/toolbar-section.tsx`
- `minimal-tiptap/hooks/use-theme.ts`
- `navigation-menu.tsx`
- `pagination.tsx`
- `progress.tsx`
- `radio-group.tsx`
- `resizable.tsx`
- `scroll-area.tsx`
- `sheet.tsx`
- `sidebar.tsx`
- `slider.tsx`
- `success.tsx`
- `tabs-underlined.tsx`
- `textarea-autoresize.tsx`
- `toggle-group.tsx`
- `toolbar.tsx`

### Removed root dependencies (39)

- `@next/bundle-analyzer`
- `@radix-ui/react-accordion`
- `@radix-ui/react-aspect-ratio`
- `@radix-ui/react-checkbox`
- `@radix-ui/react-context-menu`
- `@radix-ui/react-dialog`
- `@radix-ui/react-hover-card`
- `@radix-ui/react-menubar`
- `@radix-ui/react-navigation-menu`
- `@radix-ui/react-progress`
- `@radix-ui/react-radio-group`
- `@radix-ui/react-scroll-area`
- `@radix-ui/react-slider`
- `@radix-ui/react-toggle-group`
- `@tanstack/react-query-devtools`
- `@tiptap/extension-heading`
- `@types/canvas-confetti`
- `canvas-confetti`
- `cmdk`
- `cross-env`
- `dequal`
- `embla-carousel-react`
- `geist`
- `input-otp`
- `pgvector`
- `react-day-picker`
- `react-device-detect`
- `react-dropzone`
- `react-resizable-panels`
- `react-textarea-autosize`
- `recharts`
- `rehype-pretty-code`
- `rehype-stringify`
- `remark-parse`
- `remark-rehype`
- `tailwindcss-animate`
- `unique-names-generator`
- `vaul`
- `zustand`
