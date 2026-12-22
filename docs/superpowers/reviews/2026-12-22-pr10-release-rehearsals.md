# Evidence for the remaining PR #10 release checks

This December 22, 2026 self-review supplements the [earlier readiness record](2026-12-22-release-readiness.md).
It covers specific parts of the [open items](../plans/2026-10-18-self-hosted-single-tenant-implementation-plan.md#release-dependency-before-p14).
P00 is deferred. No release, live install, retirement or merge is approved by
this record.

## P12 without inference

On the standalone build from `388822ec`, Linux Chromium 158.0.8127.0 used a
local HTTPS origin and generated a Connect request with S256, matching state
and callback, a Secure HttpOnly pending cookie, a suggested limit of 10 and
a monthly reset. At 15:02 UTC a separate cookie-free client sent the generated
authorization URL to OpenRouter and followed the sign-up redirect (307, 200).
The test domain stayed on loopback. No customer site, provider consent,
code exchange, billing operation or public-domain callback was involved.

The original private [label review](2026-11-17-p12-integration-evidence.md#december-21-fixture-approval)
still validated for 40 screening, 80 moderation and 20 search cases. Both
80-case regression archives loaded. Five changed receipt variants failed.
At 15:41 UTC three read-only metadata requests returned HTTP 200. The listings
included `google/gemini-4-hydrogen-20261112` and `openai/text-embedding-3-small`.
A key limit that excludes BYOK does not establish how a future request will
be routed. There were zero new inference requests. No qualification result
can be inferred from catalogue metadata, a signed-out page or approved labels.
The [account checks](2026-11-17-p12-integration-evidence.md#live-connect-and-operator-record),
measurement, independent result review and measured-image checks remain due.

### Connect from an admin page

On `b30b3c26`, Chromium 158 on Linux sent the board origin in the HTTP
referrer when Connect opened a code-entry tab from Activity or the admin
header. The authorization URL omitted the callback and state. A second
test with public indexing off also sent the origin. Direct visits to AI
settings omitted it. These observations used a local stand-in for the
authorization page. They do not establish whether the provider would list
the board.

The [admin layout](../../../app/%28first-party%29/admin/layout.tsx) now
limits referrers to the same origin. AI settings and the return page
retain their stricter policy. The [browser checks](../../../scripts/e2e/onboarding-browser.ts)
verify an empty referrer on the provider page and check state separately
from the callback address. A headless request still includes the board
name in the proposed key label. The public redirect intentionally sends
the board address as part of the callback.

### Acceptance report integrity

I replayed both [branch](https://github.com/feedbackland/feedbackland/actions/runs/51148375662)
and [proposed merge](https://github.com/feedbackland/feedbackland/actions/runs/51148396454)
archives from `f66cf063` in disposable directories. Both original summaries
contained all 47 successful groups and 14 PNGs. The previous upload check
issued a packed-widget receipt for 11 of 12 altered copies per archive.
The seven widget groups alone could still pass when the backup, egress or
AI group was missing. A summary still marked running produced no receipt.

The [runner](../../../scripts/verify.ts) and [upload check](../../../ci/phase-six-evidence.mjs)
now independently enforce the [full inventory](../../../ci/phase-six-contract.mjs).
Each group must appear once with a passing status and evidence. The image,
commit and operator obligations must agree. The runner checks each PNG
container and records its SHA-256. CI compares the actual bytes again
before emitting the widget receipt. A failed or interrupted run may
still provide diagnostics without a receipt.

For the replay only, I calculated the missing screenshot hashes from the
original archived files. Both complete reports passed and all 24 altered
copies were refused. The changes included a repeated group, a failed backup,
empty evidence, a different image or checkout, missing operator obligations,
a deleted screenshot and a flipped PNG byte. The image validator separately
accepted 84 actual screenshots from three revisions and rejected one
damaged copy of each. [Regression tests](../../../scripts/e2e/runner-failures.ts)
also remove, duplicate, fail and strip the evidence from every required group.
The inventory checks completeness. Human review of the results and the
separate live operations remains necessary.

### Deletion during search indexing

The [proposed merge for `e1aa4e20`](https://github.com/feedbackland/feedbackland/actions/runs/51180354124/job/158074344808)
reported a PostgreSQL deadlock while deleting from `feedback` after the
1,000-post sample. The log identified the delete but did not include both
queries. A local PostgreSQL 18.6 test at `29081cfd` reproduced SQLSTATE
`40P01` with the actual vector writer and a competing delete. One test
locked a post in a cohort of 1,000 before deleting the cohort. Another
locked a single post while the writer updated its reply first. Cascading
the delete then needed the reply lock.

The [worker](../../../lib/llm/embeddings.ts) skips busy candidates before
requesting vectors. Its selection transaction ends before calling the
provider. The [write](../../../lib/llm/search-index.ts) checks availability
again under the existing lease, generation and revision checks. A busy
revision stays pending. The [regression test](../../../scripts/e2e/durable-search.ts)
holds post and reply locks on a separate connection, checks that the free
row commits, verifies zero requests for the locked rows and then checks
that a single batch indexes both after release. The deployment test emits
`P13_BACKFILL` only after confirming the workload rows are gone.

With the change, ten bulk deletes and ten cascading deletes completed.
With 128 of 256 rows locked, the worker indexed the 128 free rows in
two batches and the rest in two more after release. A separate six-row
test took locks from inside the simulated provider response. It removed a
post and its reply, edited another post and kept two rows locked. Only
the unchanged, available row got its original vector. Later batches
indexed the revised text and the two released rows. These tests used
synthetic content, a local response fixture and no paid requests.

## Registry and lifecycle

At `92517d8a` the [branch](https://github.com/feedbackland/feedbackland/actions/runs/51084941803)
and [proposed merge](https://github.com/feedbackland/feedbackland/actions/runs/51084961030)
passed six jobs each. Both native runners uploaded their image by digest to
a temporary loopback registry and signed the index with a disposable key.
The signed index verified and its unsigned child failed. Downloaded files
passed [layer, build identity, SPDX and SLSA checks](../../../ci/release-layout.mjs).
The rehearsal permits an OCI referrers index only for the expected child
and the recorded attestation digests. A separate local test introduced an
unexpected `latest` tag and the check stopped before signing.

Both runs upgraded with `9999_v3_probe` and switched back to the original
image. The anonymous read and stored post survived each switch, the old
binary reported a newer database, and stale writes were zero. The two
[unpublished test images](../../../ci/lifecycle.sh) cannot substitute for
the signed public rc.1. The first private edge, visibility change and each
tag still follow the [release procedure](../../../deploy/releases/README.md).

### Populated databases

On December 22 at 17:18 UTC the [migration list](../../../deploy/releases/NOTES.md#database-changes-in-the-first-candidate)
at `63722662` matched all eleven registered migrations in order. A local
PostgreSQL 18.6 trial started with synthetic accounts, reset grants, posts,
comments, votes, insights and AI settings. It covered each of the eleven
migration starting points, the earlier 0010 index and a simulated shared
restore transaction. On each database a failing last migration rolled
back the ledger and sampled data. A normal upgrade and repeat boot then
passed, including orphan removal, vote totals after deleting a voter,
search preferences and preservation of status-like discussion.

At 17:21–17:22 UTC a second trial used real custom-format dumps, age
encryption, byte comparison after decryption and single-transaction
restore to a different database on that local cluster. The source and
destination had different non-superuser owners. The cluster administrator
preinstalled pgvector. Each of the eleven versions plus the early 0010
case ran in two configurations. One used the public schema and 768
dimensions. The other used `board_data`, pgvector in `extensions` and
3,072 dimensions. The latter omitted only the precreated extension schema
entry from the restore list. All 24 restores matched the source data
sample and ledger before the upgrade and passed the failure, upgrade
and repeat checks. These are development schemas on one local cluster.
The [public baseline requirement](../../../CONTRIBUTING.md#lifecycle-verification)
remains open.

## Nine deployment configurations

The [branch](https://github.com/feedbackland/feedbackland/actions/runs/51096566819/job/157781832390)
and [proposed merge](https://github.com/feedbackland/feedbackland/actions/runs/51096588554/job/157781406059)
AMD64 jobs for `f8aadf9a` ran [the installation test](../../../scripts/e2e/target-installations.ts)
on the exact native image and packed widget host. Each exercised Render,
Railway and the seven stores. The Linux PostgreSQL image came from the
`pgvector/pgvector:pg18` index
`sha256:63e9cea029fb69c2afb405eadc3e39e40d0619028d7745d203c04fd3352d3f2d`.
The AMD64 and ARM64 child manifest bytes were also checked independently.

- Each configuration claimed the board and submitted one post from a
  separate HTTPS site. Both containers were replaced with the database
  volume retained. The administrator session, single post and consumed setup
  code survived. Umbrel received the same app password again.
- Both managed configurations refused sign-in at a different origin with
  HTTP 403, then allowed it after the `APP_URL` change. The System page,
  three provider callbacks and widget snippet followed the new domain.
  Sessions recorded the two intended fixture addresses, even with conflicting
  headers. The local proxy supplied these values. The actual ingress, billing,
  traffic switching, domain and recovery checks in the [walkthrough](../../../deploy/TARGETS.md)
  remain open.
- Both Render Blueprints matched the [published JSON schema](https://render.com/schema/render.yaml.json).
  Three malformed variants of each failed. The local inputs modelled the
  [Render generator](https://render.com/docs/blueprint-spec#generating-random-secrets)
  and [Railway variables](https://docs.railway.com/templates/create). Confirm
  the actual generated values privately at deployment.

### Recovery with disposable data

Between 15:01 and 15:05 UTC the separate standalone test from `388822ec`
exercised the nine setup and authentication configurations with local TLS,
Chromium 158 and PostgreSQL 18.6. A second user signed in through the
packed drawer. Each popover submitted one post. The administrator uploaded
a logo. After a restart and an age-encrypted custom dump, each restore
used a new database on the same disposable cluster. The original session
worked, the single post and logo bytes matched and the setup code stayed
cleared. Render and Railway used the original injected authentication
secret. Their encrypted fixtures were 73,604 and 73,547 bytes respectively.
This exercise covers application recovery. It says nothing about a particular
platform's scheduled backups or recovery window. See the [separate off-host
drill](2026-12-22-p13-operations.md#neon-and-off-host-recovery).

### Fresh clusters and rotation

A follow-up at `42e2efbe` from 15:55 to 16:01 UTC used local standalone
build `affa096a3578e9aea30f7140508e00ab45c752df799fb9838b335a0a5c662271`
and the [branch's target widget host](https://github.com/feedbackland/feedbackland/actions/runs/51101489904/artifacts/17566320288).
Chromium ran the same nine journeys on local HTTPS. Each encrypted dump
restored into a newly initialized PostgreSQL 18.6 cluster with a different
system identifier, data directory and password. Source and target ran in
one disposable container. The post, logo, original session and setup closure
survived. The wrong board title prevented rotation. On the restored copy
only, rotation revoked the old session and a new password login worked.
The original session count was unchanged. Each sign-in also cancelled a
background GET. The session endpoint, rendered admin view and independent
database checks confirmed successful reauthentication.

The two managed configurations then repeated the restore as distinct
non-superuser database owners with pgvector preinstalled by the cluster
administrator. The [external restore options](../../../SELFHOSTING.md#backups-and-private-restore)
worked for both. The Render fixture took 5.310 s from export through
verification and the Railway fixture took 3.582 s. Both contained one post
and an 88-byte logo. These timings exclude the later rotation and have no
bearing on dashboard restore time. The [published limits](../../../deploy/TARGETS.md#cost-and-recovery-checks-before-launch)
still need confirmation on the deployed services.

### Observing cutover

The [optional observer](../../../deploy/TARGETS.md#observe-a-change-of-build)
classified nine local TLS cases with ten new connections per case. Only
the ordered change passed. Redirect, timeout and 503 were interruptions.
Oversized or malformed replies and a different architecture were
unverified. A return to the first build and a run with no change failed.

A separate local HTTPS check used the public settings endpoints of the
`388822ec` and `42e2efbe` standalone builds and a shared disposable
PostgreSQL database. The first client used the browser fixture hostname
outside its local resolver and could not reach the endpoint. Using verified
loopback TLS, five samples identified each build before and after the
switch and five more identified the original after rollback. The observer
also classified a 502 while the app was stopped as an interruption.
The administrator session, single post and logo survived. This tested the
sampler on unpublished builds. It provides no evidence about live platform
routing or a signed public baseline.

### GitHub access

The [protected branch access job](https://github.com/feedbackland/feedbackland/actions/runs/51101490304/job/157797538386)
on `42e2efbe` used only the server guard's read permissions. It read all
three active rulesets, both environments and their ref policies, PR reviews,
job and artifact listings and deployment approval history. The package lookup
returned HTTP 404. Confirm package state independently as an owner. The
workflow neither enters a protected environment nor requests approval.

[CodeQL](https://github.com/feedbackland/feedbackland/runs/157798776668)
flagged a request-derived file path in the loopback widget host on this
revision. The revised host preloads the two build files before listening.
A local check removed its temporary copies, then loaded the widgets from
memory. The test rejected an extra script, a symlink, unrecognized paths and
POST. The original security check remains a failure on its revision.

A [fresh CodeQL result](https://github.com/feedbackland/feedbackland/runs/157811356981)
at `26f3e2cb` reported no new alerts. GitHub also warned that the PR
exceeded its full-diff limit. The worktree comparison against the GitHub
PR files API covered 812 changed paths, including previous names, statuses
and object IDs. This is a separate check of file coverage.

### Reload observations

On the same revision the [branch](https://github.com/feedbackland/feedbackland/actions/runs/51105007685/job/157811807246)
timed out waiting for the editor inside the reloaded drawer. The [merge](https://github.com/feedbackland/feedbackland/actions/runs/51105029847/job/157814117505)
received a 200 document but lost a script and never showed the setup form.
These runs failed. The original logs do not establish the underlying
network error.

The local comparison alternated two pairs of standalone replicas
(`42e2efbe` and `26f3e2cb`) on a shared disposable PostgreSQL 18.6 database.
The first diagnostic script compared a frame with its page during setup.
After fixing that comparison, 60 setup and 60 drawer reloads passed with
the original proxy. Each group switched five browser sessions together,
with simulated interruptions from 50 ms to 7.2 seconds. This did not
reproduce the GitHub timeouts.

The [revised test](../../../scripts/e2e/p13-cutover.ts) separates connection
lifetimes on the two sides of the proxy. The installation and drawer now
both require a successful GET, the correct frame and URL, the actual input
or editor, and a settings poll from that frame with the expected identity.
The timeouts and single reload are unchanged. In a separate test, 50
streaming requests used fresh upstream connections and retained both
Set-Cookie values. Deliberately truncating a script after a 200 document
failed each surface. Diagnostics reported a connection reset and content
length mismatch without logging the synthetic URL marker. The revised
proxy and reload checks passed another 60 setup and 60 drawer reloads
under the same schedule. These local runs exercised independent Node
processes. Only CI performs the actual replacement of both containers.

### Restored search

The [backup run on the same branch](https://github.com/feedbackland/feedbackland/actions/runs/51105007685/job/157811807484)
timed out waiting for the search status after rotating the restored secret.
The existing check could not tell whether the query ran or matched the
restored post. The [updated check](../../../scripts/e2e/p13-backups.ts)
waits for the administrator and original card, matches the exact POST,
checks the returned mode, status and ID, then verifies the rendered card,
query and status. An unfiltered list containing the original post cannot pass.

A local encrypted restore to a fresh PostgreSQL 18.6 cluster used a
synthetic stored credential with AI disabled. An initial status probe
ran outside the browser's fixture resolver and could not reach the board.
The in-browser check passed ten searches before the next login stalled at
the configured ten-login client limit. In a separate restore, four fresh
administrator sessions before rotation and four after it passed the
revised check. The stored credential was readable only before rotation.
One background fetch during recovery was interrupted. The session, card,
logo and search results passed their independent checks. This covers the
local paths. The full PG17 to PG18 backup job remains necessary.

### Installation browser and proxy

Both cumulative runs on `42e2efbe` passed their 47 groups. The [push](https://github.com/feedbackland/feedbackland/actions/runs/51101489904)
and [pull request](https://github.com/feedbackland/feedbackland/actions/runs/51101508094)
also passed their nine local installation journeys and separate native
registry checks. All twelve downloaded artifacts matched their GitHub
digests. The separate CodeQL finding described above still applies to
that historical revision.

At `a6788a83` the [branch](https://github.com/feedbackland/feedbackland/actions/runs/51111361813/job/157836571073)
timed out waiting for the saved post on the CapRover page after replacement.
The database count check had passed. The [merge](https://github.com/feedbackland/feedbackland/actions/runs/51111375666/job/157833112375)
stopped during Umbrel setup. These failed jobs do not establish the cause
or the behavior of either real store.

The [installation test](../../../scripts/e2e/target-installations.ts) now
uses the same [connection handling](../../../scripts/e2e/relay.ts) as the
replica test. The browser checks the loaded setup URL and the running
build before typing. After replacement it checks the original database ID,
the browser's build identity, the session and the content on that exact
card. A failure reports bounded status and network events without printing
cookies, URLs, form values or Docker logs. The test does not retry the
installation. In a separate local check of the shared relay, 50 streaming
requests passed and a deliberately truncated script failed both surfaces.
On local TLS with the standalone app at `a6788a83`, a 50 ms stop between
application processes passed for CapRover and Umbrel. Each started with
a fresh board and verified the same session and card in five fresh page
loads. This check leaves the database running.

The longer standalone comparison exercised each of the two configurations
with a 50 ms, 4.8 s, 5.5 s and 7.2 s stop. All 40 restored page loads
matched the expected build, administrator session, post ID and text.

At `4a21d7b8` the [branch](https://github.com/feedbackland/feedbackland/actions/runs/51115358318/job/157848083670)
passed all nine installations and both local lifecycle switches. The
[merge test](https://github.com/feedbackland/feedbackland/actions/runs/51115367118/job/157847421475)
recorded `script-net::ERR_NETWORK_CHANGED` during Dokploy setup. The setup
page returned 200 but there was no settings poll. That run failed.

[Chromium on Linux](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/net/base/network_change_notifier_linux.cc#194)
delays network change notifications after address updates. Creating Docker
interfaces on the same host is a possible source. The error does not
identify a particular interface or explain the earlier failures. The
[network check](../../../scripts/e2e/docker-network.ts) now waits for
2.5 seconds of stable addresses and IPv6 flags before exercising the new
containers. It fails after 15 seconds of continuous changes. Tests with a
controlled clock covered a stable host, two delayed changes and persistent
changes. A local host check took 2.576 seconds. A read error stopped the
check on its first attempt.

The same standalone revision and its [packed target host](https://github.com/feedbackland/feedbackland/actions/runs/51115358318/artifacts/17572221467)
also passed nine fresh-cluster encrypted restores and auth rotations.
Each used the same conditions as the earlier local tests. The interval
from export through restore verification ranged from 3.193 to 4.435 seconds
with a single post and an 88-byte PNG. Each email login interrupted a
background GET. The session, post, logo and database checks passed.

### Reusing a setup form across restarts

Between 17:03 and 17:06 UTC a separate local check of the same standalone
build kept a second browser context on the unclaimed setup form. All nine
configurations used separate PostgreSQL 18.6 data directories. After the
successful claim, both application and database processes stopped and
restarted on the same data. The original form still held the right code.
Submitting it with a different administrator and board name failed with
the setup error. No session cookie or second account appeared. The original
name and administrator stayed in the database.

After one cross-site post, both processes restarted a second time. Each
case had three distinct PostgreSQL start times and a single cluster ID.
The old administrator session worked. A fresh password login also showed
the same post and ID. Umbrel received the original app password each time.
Neither log-generated configuration emitted a new setup code.

An initial test stopped on an unclassified 503 in the Render scenario.
In the full repeat, the observer on the proxy counted settings GETs served
while there was no upstream. One such 503 matched the browser log during
Zeabur's planned outage. No other 5xx occurred. Each sign-in interrupted
one fetch. The independent database and authenticated page checks passed.
These are local process checks. CI separately replaces both containers
with the same volume twice and verifies rejection of the retained form.

At `63722662` the [branch](https://github.com/feedbackland/feedbackland/actions/runs/51118696253/job/157859908062)
and [merge](https://github.com/feedbackland/feedbackland/actions/runs/51118711297/job/157859414373)
both passed the two replacements on all nine configurations. Their
downloaded native records reproduced the respective distribution indexes
byte for byte. The widget hosts matched. A separate local repeat also
passed encrypted recovery to fresh clusters and restored authentication
rotation for all nine, including a second pass for Render and Railway
with changed non-superuser database owners.

## Store review

The native platforms still require the [seven installation records](../../../deploy/STORES.md)
and signed stable index. The December 22 draft checks found the following.

| Draft | Evidence and correction |
| --- | --- |
| [CapRover](../../../deploy/caprover/REVIEW.md) | The upstream dashboard validator rejected all 512 valid values with the old syntax. The slash-delimited patterns accepted 512 and rejected 2,048 malformed values. The [server mapping](https://github.com/caprover/caprover/tree/9cf1091030ff59ffd163cd64306353367386a3eb/src/user/oneclick) passed 256 service conversions. |
| [CasaOS](../../../deploy/casaos/REVIEW.md) | The upstream validator rejected the old ID and mandatory interpolation. It now reports no issues with and without a supplied password. The [v2 store builder](https://github.com/IceWhaleTech/build-appstore-action/tree/c9bb47fad5b32d7928a07978fad68801f52e910f) parsed `com.feedbackland.board`. The app and a fresh database both refused startup without credentials. |
| [Coolify](../../../deploy/coolify/REVIEW.md) | The paired URL variables separate the container port from the public origin. Parser review and local Compose rendering covered this mapping. The dashboard must still supply the real HTTPS origin and credentials. |
| [Dokploy](../../../deploy/dokploy/REVIEW.md) | The upstream template and Compose validators passed. The database uses the current hex helper. The runtime produced 256 setup values including 195 containing `+` or `/`. Together with the CapRover generation test all 1,024 generated values were distinct. |
| [Easypanel](../../../deploy/easypanel/REVIEW.md) | The [templates project](https://github.com/easypanel-io/templates/tree/51c888849f05bb572a371b5285105ebef3391542) built the draft in isolation. Chromium exercised the logo, service names, primary domain, regeneration and duplicate-name rejection and recovery. The test observed 22 distinct generated secrets. |
| [Umbrel](../../../deploy/umbrel/REVIEW.md) | The [app runtime](https://github.com/getumbrel/umbrel/tree/d6fc036223c499763b2e0b3963be49bedf3e7466/packages/umbreld/source/modules/apps) keeps app password and seed separate. The local derivation test used synthetic input. Verify the app password in the private device panel. |
| [Zeabur](../../../deploy/zeabur/REVIEW.md) | The pinned upstream template and service schemas passed and rejected seven invalid variants. The database declares TCP 5432 with forwarding disabled. Confirm isolation, dependency order and health on the platform. |

### Coolify credentials

On `273f1051` I ran ten unchanged [Coolify helper functions](https://github.com/coollabsio/coolify/tree/a4b47a917ecbcfab0e0a620e594e9bbc85a606c6/bootstrap/helpers)
with PHP 8.4.29 and the dependencies in that revision's lockfile. The
draft selected `REALBASE64_32` and `PASSWORD`. Each of 256 setup codes and
256 database passwords survived three environment text formats, including
trailing comments. Compose 2.40.3 passed all 256 pairs to the expected
services. Feedbackland accepted every setup code and matched the database
password in every connection string. Of the 256 codes, 179 contained a
plus sign or slash. Validation rejected 1,203 variants with altered padding,
noncanonical trailing bits or URL-safe substitutions.

A separate pair included both characters and the final padding. I used
the generated password with a restricted database owner and a loopback
address. The standalone app accepted the setup code. The widget submitted
one post. After restart and encrypted recovery to another PostgreSQL 18.6
cluster, the logo, post and session survived. Credential rotation revoked
the session and a new login succeeded. The real proxy, private environment
screen and native installation remain [open](../../../deploy/coolify/REVIEW.md).

## Widget acceptance and publication

The [branch](https://github.com/feedbackland/feedbackland/actions/runs/51089446734)
and [merge](https://github.com/feedbackland/feedbackland/actions/runs/51089469227)
at `a47abde8` and `2ed34b36` also passed all six jobs, 47 cumulative
groups and both archive checks for each platform. Both sets of downloaded
artifacts matched the published digests and the same V5 receipt below.

The two `92517d8a` runs above tested the package on React 17, 18 and 19
and exercised V5 on Chromium, Firefox and WebKit. Their six artifacts per
run were downloaded and checked against the GitHub digests. Both 96-byte
V5 receipts matched, SHA-256
`fef0f102531af88c47beecb40ae15c11839411ac6fa89a113d08d90737acfe11`.
The recorded package integrity was
`sha512-VGgw1aBHPQoT7UBfRRHJuZvbKjtU9ZFyOhSHIqurGj8FlEHgrfVH8T3sp+OyO006ruurZfLooaMeJj204lWqrQ==`.
The release jobs require fresh, matching receipts for the exact release
source and compute the digest again before publishing.

The [read-only registry test](https://github.com/feedbackland/feedbackland/actions/runs/51089446734/job/157755324315)
at `a47abde8` verified `feedbackland-react@2.12.1` with
[`npm audit signatures`](https://docs.npmjs.com/cli/v11/commands/npm-audit/#audit-signatures).
This resolves the local Sigstore metadata download limitation for the legacy
package. The same test independently verified the public archive, published
statements and direct workflow certificate for
[`nanoid@6.0.1`](https://github.com/ai/nanoid/actions/runs/30806684047).
An earlier fixture used a reusable signing workflow and did not match
the direct signer required for this release. Subsequent runs fixed a
reporting error and removed an obsolete domain reference in a comment.
Only the [real readback](../../../ci/verify-widget-registry.mjs) can establish
the publisher of `feedbackland-react@3.0.0`. Follow the [npm recheck](../../../CONTRIBUTING.md#react-widget)
when the signed stable server and release approvals are available.

In the same job the public Google entry page redirected (302) with
`unsafe-none` to a page (200) with a report-only same-origin policy.
The Microsoft entry page returned 200 with no opener policy header. These
were signed-out HEAD requests. Real provider redirects, COOP behavior and
device sessions still need review.

A local npm 11.19.1 CLI rehearsal at `63722662` used an anonymous loopback
fixture for the read-only trust list. Both valid permission orders passed
the [settings checker](../../../ci/widget-publisher.mjs). Twelve incorrect
responses failed, including the old repository, additional publishers,
missing permissions and dist-tag access. This cannot observe the real
account's 2FA, expiration or first trusted publication.

### Packed widget in server-rendered apps

The [React consumer job](https://github.com/feedbackland/feedbackland/actions/runs/51126794235/job/157886620659)
at `addac052` passed on client-rendered pages. A separate Next.js 16.5.1
production app with React 19.3.0 exposed two problems in that same package.
React reported error 418 during hydration. The browser also hit the page
behind the close button, even though its rectangle was visible. The drawer
clipped anything painted outside its bounds. Removing paint containment
in the test let the browser click the control at 1,220 and 390 CSS pixels.

The [drawer](../../../feedbackland-react/src/OverlayWidget.tsx) now attaches
its portal to the document after the trigger mounts and keeps the iframe
across closes. Layout and style containment remain. The Node package
entry resolves React 17's JSX runtime through CommonJS. The browser entry
remains an ES module. An explicit relative extension in the declaration
export fixes a NodeNext error that otherwise prevented checking props.

The [consumer](../../../ci/widget-consumer.mjs) passed on 17.0.2, 18.3.1
and 19.2.8 with both TypeScript resolution modes. It checks the original
server-rendered button, actual close clicks at both widths and the same
iframe after reopening. Reintroducing each regression separately failed
the new React 19 check. The production Next.js app tested a client
component and a direct import, plus an HTTP board on an HTTPS host.
All twelve drawer and popover cases passed in local Chromium with
controlled board responses. This leaves real device acceptance open.

The [branch](https://github.com/feedbackland/feedbackland/actions/runs/51138424204/job/157927335870)
and [proposed merge](https://github.com/feedbackland/feedbackland/actions/runs/51138440335/job/157927397635)
at `1a94e1af` still rendered only the drawer on Node for React 17.
An external consumer rendering the popover on 17.0.0 and 17.0.2 threw
`ReferenceError: window is not defined`. The React 17 external-store shim
reads the client snapshot even on Node. The revised [media query hook](../../../feedbackland-react/src/hooks/use-media-query.ts)
starts observing the viewport after the initial render. The consumer
caught the old failure before the fix. With the fix, both widgets rendered
on Node, a phone-sized popover opened after hydration and the draft
survived resizing to desktop width on all three supported React majors.
The independent Node 24.22.3 check covered both imports, custom and
default buttons, HTTPS, loopback and missing configuration, with React
17.0.0, 17.0.2, 18.0.0, 18.3.1, 19.0.0, 19.2.8 and 19.3.0 in production
and development modes. A separate local pass using Linux Node 18.0.0,
18.20.8, 20.20.2, 22.24.0, 24.24.0 and 26.15.1 ran the same tests
for a total of 1,008 renders without a warning or error. The binaries matched their official
[Node release checksums](https://nodejs.org/dist/). This measures package
compatibility only. The server requires the documented Node 24 runtime.

The [first Firefox check](https://github.com/feedbackland/feedbackland/actions/runs/51141775465/job/157939099414)
rejected a synthetic message before delivery. The consumer now uses a real
second frame at the board origin, then navigates the original frame to
another origin. It checks the sender and origin of each browser event.
Neither message may reveal the board. Only a ready message from the
restored board may dismiss the loading screen in this test. Dropping
either check separately failed the Chromium test.

At `32bc00eb`, both the [branch](https://github.com/feedbackland/feedbackland/actions/runs/51144320339/job/157947927550)
and [merge](https://github.com/feedbackland/feedbackland/actions/runs/51144339950/job/157947997537)
reported six cross-origin document errors on WebKit with React 17.
The focus manager tried to follow focus into the embedded document.
The drawer now focuses Close on opening and leaves the board in charge
of focus inside its own frame. The test tries to move focus back to
the host while the drawer is open, types a draft in the frame and
checks it after reopening at phone width. It also checks that keyboard
opening followed by Escape restores focus to the trigger. Page errors
still fail the job.

On [a later Firefox run](https://github.com/feedbackland/feedbackland/actions/runs/51145603291/job/157952371332)
the field was empty after keyboard input. A slowed local Chromium test
showed that the panel could move 59 pixels during the click, though
Chromium retained the input. The consumer now awaits the actual host
transition and checks focus on the field as well as on the frame.
The [widget runner](../../../ci/widget-browsers.sh) shares the pinned
browser image with the cumulative suite. An [earlier run](https://github.com/feedbackland/feedbackland/actions/runs/51141755524/job/157939028482)
had exhausted the job time limit downloading system dependencies.

Waiting for the slide was insufficient. On `4e0adf04` the [branch](https://github.com/feedbackland/feedbackland/actions/runs/51147001895/job/157957235834)
and [merge](https://github.com/feedbackland/feedbackland/actions/runs/51147021532/job/157957299706)
both focused the frame but failed the input focus check in Playwright
1.64.1's Firefox. Playwright documented a [focus emulation regression](https://github.com/microsoft/playwright/issues/43506).
The 1.66.1 [Firefox patch](https://github.com/microsoft/playwright/blob/v1.66.1/browser_patches/firefox/patches/bootstrap.diff#L482-L501)
permits focus transfers between documents. The lockfile and Linux runner
now use 1.66.1 together. The test still requires a single click on the
input, real keyboard entry and the retained draft. It records only element
types, focus state and coordinates on a missed click. Every pairing runs
before the job decides whether to issue a receipt.

Earlier local packs also exposed two reproducibility differences. At
`addac052`, a restrictive file creation mask changed tar headers without
changing any file contents. Linking dependencies from another checkout
changed 68 generated path comments. With ordinary in-tree dependency
paths and 0644 files, the SHA-512 integrity matched both GitHub jobs.
The test did not modify the compared archives. These old receipts do
not represent the revised package. Repeat the comparison on the final
candidate.

### Installation links before merge

The [widget README on the hosted branch](https://github.com/feedbackland/feedbackland/blob/99e3d0eeca1b72f2770a209e7fb4000b0ff0dd05/feedbackland-react/README.md)
still asks for a hosted ID. A v3 visitor following the former npm homepage
would get those instructions while #10 remained open. The
[package check](../../../ci/check-widget-release.mjs) and
[registry readback](../../../ci/verify-widget-registry.mjs) now require
the version's own README, the repository directory and the issue tracker.
The CapRover help link follows the server version. The parking page keeps
its repository link and adds the first widget release's installation guide.
That guide includes the signed server record's installation instructions.
The specified npm deprecation message stays unchanged.

Four disposable Git checkouts reproduced the default branch and tested
the candidate branch, simulated server tag and simulated widget tag.
The stable checkout resolved the Compose image to
`ghcr.io/feedbackland/feedbackland:1`. The widget tag linked to the guide
that checks out the same server revision. npm read the simulated 3.0.0
metadata from a local registry with one anonymous GET. All 25 historical
2.x drawers exposed both parking links over local HTTPS. No remote tag or
public release was used. The [release walkthrough](../../../deploy/retirement/RUNBOOK.md#stable-release)
still requires checking the actual links after publication.

### Admin widget installation

The only npm command on the Widget page at `f66cf063` asked for
`feedbackland-react@^3`. npm returned E404 on December 22. Until that
release is available, the page also explains how to pack a matching
checkout, how to install the tarball and where to find the local README.
The versioned online README still requires the corresponding server tag.

Five of ten copied examples changed the label and class name after TSX
compilation. Quoted JSX attributes preserved the backslash escapes literally.
All ten now reproduce the original props in React. The viewer renders
examples as text until the matching highlighted result arrives.
[Browser checks](../../../scripts/e2e/widget-instructions.ts) compare the
preview, highlighted example and copy payload after editing the label and
switching to a popover. The LAN path checks the text selected for manual
copying. The HTTPS path captures the write inside the page without touching
the system clipboard. These checks do not publish or stage a package.

### Submissions during a slow response

The [branch](https://github.com/feedbackland/feedbackland/actions/runs/51168480789)
and [proposed merge](https://github.com/feedbackland/feedbackland/actions/runs/51168490633)
at `273f1051` and `ed36d270` passed all 47 cumulative groups. The branch's
release rehearsal reproduced the packed V5 archive. The downloaded widget
host still reproduced two problems in separate tests with delayed replies.

- In Chromium 158, activating Submit twice in the same JavaScript turn sent
  two identical POST requests. The button became disabled after validation
  had already started twice.
- While the button was disabled the text remained editable. A successful
  response erased the new text. This also happened after closing and reopening
  the form or resizing across the mobile breakpoint.

The [popover](../../../feedbackland-react/src/PopoverWidget.tsx) now claims
the submission synchronously before validation and releases it on completion,
including invalid input. The field is read-only while the request runs.
At both 390 and 1,280 pixels, the six cases per width each sent one request.
The form retained the draft after refusal and cleared it after success.
The [consumer](../../../ci/widget-consumer.mjs) also exercised form submission
while the button was disabled. Local packed Chromium tests passed with React
17.0.2, 18.3.1 and 19.2.8. The replies were fixtures. A user retry following
a lost response still requires checking the board for a completed write.

### What a successful submission means

The [downloaded widget host](https://github.com/feedbackland/feedbackland/actions/runs/51180354124/artifacts/17597208835)
at `e1aa4e20` sent a single request but still accepted any 2xx reply.
A local browser test at 390 and 1,280 pixels supplied twelve responses
per width. Each set included a valid creation, a server error, and ten
misleading 2xx responses. Those included a 200 HTML page, an empty 204
and a 201 with malformed JSON. All twenty misleading replies cleared
the draft and displayed a false success.

The widget now checks for the [server's 201 and post ID](../../../app/api/feedback/create/route.ts)
before clearing the form. It offers a board link for uncertain delivery
and never retries automatically. A reply received while closed remains
available on reopening. Local Chromium tests with the revised archive
accepted both valid replies and preserved the draft for all 22 failures.
Separate checks covered closing before a success, a rate limit and a
broken connection, and used a browser clock to exercise the five-minute
timeout. A timeout cannot establish whether the write reached the board.

The same trial passed text from the widget through the server's content
parser. Previously, `<Button>` disappeared and `&copy;` became a copyright
symbol. The public route also serves HTML clients. The popover now escapes
its textarea and represents newlines with line breaks before submission.
Literal text and line breaks survived in both cases. The
[installation checks](../../../scripts/e2e/target-installations.ts) compare
the stored HTML and plain text with the submitted example, then verify the
public card after replacement. The 2.x archives remain unchanged.

### Migration from supported 2.x clients

On `26f3e2cb` an independent Linux Chromium 158.0.8127.0 rehearsal used
the actual npm archives of 2.11.0, 2.12.0 and 2.12.1. All three accepted
the explicit local board root and a synthetic platform ID. The drawer
signaled readiness and preserved the visitor session across reload.
The popover sent one request with the legacy ID and a unique description.
The browser could read the HTTP 201 acknowledgement and returned ID.
PostgreSQL contained one matching row per ID and description. No browser
request left the independent HTTPS host and board running on loopback.

While making this repeatable, Chromium blocked a Playwright-synthesized
parent document from opening the local board. The [migration check](../../../scripts/e2e/widget-migration.ts)
uses the real loopback TLS listener for both origins and leaves browser
network protections enabled. Only the opt-in protected push downloads
these three archives in the native test. The complete historical inventory
and each archive's integrity must match before the browser runs the client.
This tests server-first migration with an explicit URL. It does not carry
over hosted accounts or data.

The repeatable check passed locally with logout and a second login added
for all three versions. The initial local probe had waited for a response
body from the browser automation client after the database write. Reading
the acknowledgement inside the browser verified the returned ID. The
repeatable check asserts HTTP status, CORS, the success message, exact
request body and a single database row for each unique submission.

## Hosted retirement rehearsal

At `b6d80fdf` the [inventory](../../../ci/retirement-inventory.mjs) covered
105 versions of 0.x, 58 of 1.x and 25 of 2.x. A separate local check verified
the npm registry signatures for all 188 version and integrity pairs. None
had been deprecated and `latest` was 2.12.1. The check for a completed
retirement correctly rejected this state and 13 altered fixture states.

All 25 pinned 2.x archives ran against local parking in Chromium. Each drawer
showed the retirement page. Each popover made one synthetic submission,
received HTTP 410 and displayed an error. The older trigger APIs and the
later readiness message are covered separately. Browser requests stayed
inside the fixture. The [cutover procedure](../../../deploy/retirement/RUNBOOK.md)
still requires live checks, dated retirement operations and an authenticated
owner to deprecate the old range. The verification command never writes to
the registry.

### Rapid popover submissions

On a repeat, the 2.2.3 check missed the error message. A separate local
Chromium trial submitted immediately after opening each published 2.x
popover. All 25 initially displayed an error 31–61 ms after opening, then
cleared it at 103–105 ms. Every request had received a 410. On the revised
parking server, all 25 showed an error at 179–205 ms. After another check
520 ms after submission, all 25 still showed it and none had reopened the
form. The normal browser test also checks persistence beyond the 100 ms
reset. This change only delays the retired feedback submission response.

The [branch's migration check](https://github.com/feedbackland/feedbackland/actions/runs/51111361813/job/157836571073)
at `a6788a83` passed before the later installation failure. A separate
[source scan](https://github.com/feedbackland/feedbackland/actions/runs/51111375666/job/157833112299)
correctly rejected a historical field name in the new test. Both tests
now use the original client fixture to assert the complete request body.
The scanner and its exceptions are unchanged. The local self-hosted
migration used ordinary typing for all three clients. Very fast 2.x
submissions to the working API can still lose an acknowledgement. Verify
the post before retrying. The 3.x client clears its state on opening.

### Browser preflight over local TLS

A separate check at `4a21d7b8` used an ephemeral TLS certificate and
resolved all names in the disposable Chromium process to a single
loopback listener. There were no browser route substitutions. An initial
test inspected headers with a Node getter that did not retain the
arguments to `writeHead`. Capturing those arguments directly and checking
the response in the browser gave the following results at 16:56 UTC.

- All 25 pinned 2.x packages loaded the framed page, signaled readiness
  and exposed the correct repository link. Every inspected browser
  response came from loopback.
- Each popover sent its own OPTIONS request (204) and one POST (410).
  Chromium returned a readable CORS response with the retirement code.
  The error remained visible, no form reopened and no cookies were set.
- The apex and wildcard deep links returned 200. An old API path returned
  410. Live DNS, TLS, redirects and customer-facing behavior still need
  verification at the approved retirement time.
