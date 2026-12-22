# Self-hosting release readiness on December 22, 2026

[PR #10](https://github.com/feedbackland/feedbackland/pull/10) holds the
integration branch. The [plan](../plans/2026-10-18-self-hosted-single-tenant-implementation-plan.md)
separates preparation from acceptance. This record is a self-review.
It grants no publication, merge or customer-contact approval.

## P00 and P12

The hosted service remains separate. [Signup closure and notice](../../../deploy/retirement/RECORD.md)
are deferred. Both deadlines must allow at least 30 calendar days after
actual notice. The private 140-case label receipt still passed the offline
validator for manifest `81aab795cd3ee16a9a2834b2360b3554a511bbd37c7d56a56589d14105f892ef`.
No additional paid request was made for these changes. Neither previous
attempt produced a complete qualifying report. The live Connect flows, a
complete measurement, independent receipt and heading review, and verification
on the measured image remain [open](2026-11-17-p12-integration-evidence.md).

## P13 verification

The December 22 [branch run](https://github.com/feedbackland/feedbackland/actions/runs/50947106213)
at `ef5e6b08` and [proposed merge](https://github.com/feedbackland/feedbackland/actions/runs/50947113407)
at `306ee95e` passed all five jobs and 47 cumulative groups each. The
read-only runtime checks passed. For a seeded board of 1,000 posts, the
index advanced from 64 to 192 during each journey. Peak simultaneous
app and database samples were 428.8 MiB over six samples and 424.8 MiB
over five. These are sample maxima under the test load.

| Linux job in branch then merge order | Unpublished child | Next build |
| --- | --- | --- |
| [AMD64](https://github.com/feedbackland/feedbackland/actions/runs/50947106213/job/157277175682) | `sha256:afe14cfc4182952e0efdef0457ce94f56550b0a61e9d576e42a4bc7bbca9c0d7` | `e62600b649eba885431b799d7c7d7a60eecea95ec34404de05fa8254b4a0cd86` |
| [ARM64](https://github.com/feedbackland/feedbackland/actions/runs/50947106213/job/157277175846) | `sha256:affad246e9651eb21c893e7972942fbae52322adcf5f4a0e91761343361268c9` | `e16a2398366134312abc288efe6d8d94aafd48f065cb9437df3600b59b5f5736` |
| [AMD64](https://github.com/feedbackland/feedbackland/actions/runs/50947113407/job/157277198814) | `sha256:e0e67bc23fed9d0b212660e6b5c0b4eb90ca3e3d59056b7c500af782a0a41f98` | `69397d14b7c55432d8099fd59db0779ded08a4bebdd9ebf300870849c2611e8e` |
| [ARM64](https://github.com/feedbackland/feedbackland/actions/runs/50947113407/job/157277199004) | `sha256:1f09cf05d507e9bf73054bffd7f6246976fb57633c0accc8ec46634a32fa6613` | `e614e64b40a1b0d85b677c4c5e96dbc50498100bf93b456369370fe95ff1c4aa` |

Both builds exercised stop/start replacement with alternating replicas.
Old setup and recovery forms sent no stale actions. A late action was
rejected and the reloaded drawer retained its query. All four archived
local distribution records available during review passed the new index
and child identity verifier. The [recovery notes](2026-12-22-p13-operations.md)
distinguish the loopback exercise from the required independently
administered host. Manual Neon TLS, off-site recovery, live provider and
platform checks remain open.

## P14 and P15

The [branch](https://github.com/feedbackland/feedbackland/actions/runs/50965363653)
and [proposed merge](https://github.com/feedbackland/feedbackland/actions/runs/50965372078)
at `af4d9b2b` and `4a660329` ran the native image jobs and V3 rehearsal.
The registered migration created its empty table once, a post survived
two switches, rollback logged the newer database and stale writes were
zero. A separate local PostgreSQL 18 worker refused a divergent migration
history with a missing entry. The fixture exists only in an archived
build context. The production registry remains unmodified.

The [lifecycle job](../../../ci/lifecycle.sh) requires the signed public
rc.1 record for any subsequent version. It verifies anonymous access to the
immutable tag, workflow signature, OCI index and both image configurations.
The real public candidate, [Render and Railway walks](../../../deploy/TARGETS.md),
domain and client-IP behavior, cost, recovery and update observations remain open.

## P16 through P18

- The packed widget runs on React 17.0.2, 18.3.1 and 19.2.8 in separate
  HTTPS browser fixtures. The type fixtures require a URL. Mixed content,
  credentials, cross-frame sender validation, throttling, daily reset,
  service outage and retry are covered. Testing exposed a CommonJS import
  and a missing forwarded ref in the older React consumer. Both were fixed.
- The [signup overlay](../../../deploy/retirement/freeze/) targets only the
  hosted revision. A local Chromium test of the [parking service](../../../deploy/retirement/parking/)
  observed the legacy ready message and readable HTTP 410 after preflight.
  The live site, real OAuth devices, SMTP, release buttons, deprecation,
  exports, deletion and revocations still require dated operator evidence.
- All [seven store packages](../../../deploy/STORES.md) passed generation and
  format checks. Each has a separate manual review record. The current
  image placeholder deliberately prevents installation. Verify private code
  retrieval and persistence on each real platform before endorsement.
  The [Umbrel manifest](../../../deploy/umbrel/REVIEW.md) uses its private
  app password panel and passes the upstream 2.1.1 schema. A real device
  still needs to confirm the displayed value and persistent storage.

### Additional isolated checks

The hosted overlay on a clean archive of `be7fada3` passed a locked install,
widget build and application typecheck. The production build passed with
synthetic service configuration and local font fixtures after the hosted
Google Fonts requests failed. Ten direct calls to each of the two server
actions with valid fixture inputs returned the closed response. Invalid
inputs failed validation. The registry copy of `feedbackland-react@2.12.1`
also completed the drawer handshake and received a readable HTTP 410
from the local parking service. No hosted deployment was changed.

The local standalone build at `5bd9103f` exercised the four Compose
definitions and the three other stores' service environments in isolated
Docker projects. The PG18.7 Linux AMD64 filesystem came from the pinned
pgvector index. A flattened local import preserved the upstream runtime
configuration to fit the test host. The test supplied private volumes,
loopback ports and fixture values in place of store dashboards and proxies.
Each board was claimed through the UI. After replacing both containers,
the session, stored post, setup closure and a fresh login passed on all
seven. The revised Umbrel case also verified that the stored setup code
remained empty despite receiving the same app password on restart.
These checks do not establish native installation or recovery on any store.

## Release and dependency audit

GitHub already has a [v1.0.0 release](https://github.com/feedbackland/feedbackland/releases/tag/v1.0.0)
and v2 tags. The new Git prefix `server-v` preserves them. The registry
version remains `1.0.0-rc.1`. Standard release jobs still require main ancestry
and a passing push on the exact commit. No signed public candidate exists.
The owner authorized implementation of the [PR #10 exception](../../../deploy/releases/README.md).
Each tag and the visibility change still need separate decisions.

GitHub listed Preview and Production only. The installation denied ruleset
and both release environment creation requests with HTTP 403. [Read-only guards and administrator setup](../../../CONTRIBUTING.md#publishing-the-server)
cover server and widget releases. Confirm both environments, protected tags,
npm trusted publishing and Dependabot settings independently.

The local Node 24 installation passed a clean locked install, typecheck,
repository lint with zero warnings, production build, seven Kubernetes
resources, release contracts and widget checks. The dependency audit
initially reported four moderate entries. Updating the HTML parser moved
CSS selection to [css-what 8.1.0](https://github.com/advisories/GHSA-4x64-245j-54h4).
The two affected [semver ranges](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)
now resolve to 6.3.2 and 7.8.6. A fresh full npm audit returned zero findings.
Recheck the latest branch and proposed merge on PR #10 after every change.
