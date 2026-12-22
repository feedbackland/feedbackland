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
distinguish the loopback exercise from the later [Neon TLS and off-host
recovery drill](2026-12-22-p13-operations.md#neon-and-off-host-recovery).
Live provider and platform checks remain open.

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
  The [published 2.x client](../../../deploy/retirement/RECORD.md#at-retirement)
  also passed local drawer and popover tests with browser networking disabled.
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

After the initial HTTP 403, the owner applied the [administrator setup](../../../deploy/releases/README.md#protect-the-source-and-both-destinations).
On December 22 the live read-only checks confirmed all three rulesets
(`30209128`, `30209130`, `30209133`) including their bypass actors, and
the `server-release` (`31715361143`) and `widget-release` (`31715366283`)
environments. Both enforce reviewer and ref restrictions, prevent self-review
and disable administrator bypass. Recheck these settings, the exact commit
and both acceptance runs before each tag. The owner must still approve that
release and its deployment separately. No final merge approval is recorded.

The owner confirmed enabling private vulnerability reporting, Dependabot
alerts and Dependabot security updates on December 22. GitHub's
[private reporting endpoint](https://api.github.com/repos/feedbackland/feedbackland/private-vulnerability-reporting)
returned `enabled: true`. The two Dependabot reads returned HTTP 403 for
the integration, so their evidence is the owner's confirmation. See the
[npm settings review](#npm-publisher-and-package) for the later owner check.

### npm publisher and package

On December 22 the package owner saved the settings and supplied a private
view of the saved `feedbackland-react` configuration. It showed one GitHub
Actions publisher for `feedbackland/feedbackland`, `release-widget.yml` and
`widget-release`, with publish and staged publish permissions, no dist-tag
permission and the restrictive 2FA option selected. Bypass tokens were
disallowed. This is a review of owner-provided evidence. No npm credential
or private screenshot belongs in the PR.

npm displayed **Pending validation** with a deadline of **December 24, 2026
at 12:37 UTC**. The first successful trusted publish validates the entry.
If the [two-day window](https://docs.npmjs.com/trusted-publishers/#trusted-publisher-configuration-expiry)
passes first, follow the [recreation and verification procedure](../../../CONTRIBUTING.md#react-widget)
at release time. Neither the saved configuration nor an offline rehearsal
proves that the registry accepted an OIDC exchange.

The public latest version was still `2.12.1`, with the historical repository
`feedbackland/feedbackland-react`. The 3.0.0 archive declared the correct
monorepo and package directory. The local Node 24.22.3 and npm 11.19.1
rehearsal produced 121,301 bytes and integrity
`sha512-EF9kdMhrjR0FMyvGyrk3DAPO5MvNHgVHSg20cLucWCnMmUoZS/dfgYdZFspGwbY0dyfcjpXVOIisMLW8Iw3tbQ==`.
All three React consumers passed. A changed byte failed verification.
The [widget workflow](../../../.github/workflows/release-widget.yml) carries
the tested digest across jobs. Each release must use its own digest.
The read-only release preflight stopped at the stable server prerequisite.
Nothing was staged, tagged or published.

Both [branch](https://github.com/feedbackland/feedbackland/actions/runs/51061990858/job/157660396359)
and [merge](https://github.com/feedbackland/feedbackland/actions/runs/51062004471/job/157660442391)
consumer jobs on the `13d70313` PR revision reported
`sha512-VGgw1aBHPQoT7UBfRRHJuZvbKjtU9ZFyOhSHIqurGj8FlEHgrfVH8T3sp+OyO006ruurZfLooaMeJj204lWqrQ==`.
The local checkout created files with mode 0600. Repacking the same six
files in a disposable directory with mode 0644 reproduced the CI digest
and yielded 121,303 bytes. Each file's contents matched the original.

The published 2.12.1 tarball independently matched the registry SHA-512.
Its registry signature verified with the current key from the [npm keys endpoint](https://registry.npmjs.org/-/npm/v1/keys).
The local `npm audit signatures` command could not retrieve the Sigstore
timestamp (HTTP 403). The direct signature check covers only this legacy
package. Check the real 3.0.0 provenance on a connected release host.

### Audit follow-up

- The [drawer test](../../../scripts/drawer-auth-check.ts) now exercises
  reload, mismatched deployment and HTTP 502 recovery through the packed
  widget in three engines. The upload check requires all nine observations,
  fault counts and screenshots. Cookie isolation and clipboard checks in
  this script use Chromium. Real device and provider checks remain due.
- The [lifecycle test](../../../scripts/e2e/p13-cutover.ts) now checks the
  post separately in PostgreSQL, the anonymous board response and the rendered
  card after each switch. A [prior rehearsal](https://github.com/feedbackland/feedbackland/actions/runs/51040437913/job/157586963853)
  succeeded at the SQL check after rollback but timed out on a page-wide text
  match. That run remains a failure. Only fresh results count.
- V6 scans tracked and unignored source paths, including SQL, shell scripts
  and the full widget. The two ordinary language exceptions are exact text
  fragments in frozen moderation data. The migration guide exemption covers
  only its retired property instruction. The legacy project ignore is gone.
- [Offline release tests](../../../scripts/e2e/release-progression.mjs)
  exercise the source check from a private edge to two candidates and a
  stable release, regenerate seven wrappers and check both installation
  stages. All tags, digests and deployment links in this test are local
  fixtures. [Current CI results](https://github.com/feedbackland/feedbackland/pull/10/checks)
  must be matched to the reviewed revision. No simulation closes a live gate.

The local Node 24 installation passed a clean locked install, typecheck,
repository lint with zero warnings, production build, seven Kubernetes
resources, release contracts and widget checks. The dependency audit
initially reported four moderate entries. Updating the HTML parser moved
CSS selection to [css-what 8.1.0](https://github.com/advisories/GHSA-4x64-245j-54h4).
The two affected [semver ranges](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)
now resolve to 6.3.2 and 7.8.6. A fresh full npm audit returned zero findings.
Recheck the latest branch and proposed merge on PR #10 after every change.

### Security and browser rechecks

The [new main commit](https://github.com/feedbackland/feedbackland/commit/99e3d0eeca1b72f2770a209e7fb4000b0ff0dd05)
added a Dependabot template with an empty ecosystem. PR #10 incorporates that
base and [configures the shared npm lockfile](../../../.github/dependabot.yml).
GitHub [accepted the configuration](https://github.com/feedbackland/feedbackland/runs/157598155720).
Separate audits of both committed workspaces with the same npm options found
43 affected packages on that main revision and zero on `0c031e34`. The GitHub
push message separately reported 85 alerts on the default branch. The
repository owner controls remediation there. This PR remains open.

A repeat npm audit on December 22 at 20:46 UTC reported 48 affected packages
on the same main revision and four on `551f5892`. All four PR findings
traced to `domutils`. The [upstream advisory](https://github.com/advisories/GHSA-42h4-gpjh-8xhf)
lists 4.1.0 as the first fixed release and no fix for 3.x. The lockfile now
selects 4.1.2 throughout. The [override](../../../package.json) applies only
to `htmlparser2@10.1.0`, which still requests 3.x through the text converter
and sanitizer types. Remove it when both consumers use a patched dependency
without it. The widget package has no new dependency.

An independent clean installation on Node 24 with npm 11.19.1 resolved
one copy of `domutils`. The full npm audit, including development and optional
dependencies, found zero affected packages. Local comparisons used 32 HTML
patterns with 15 text samples. Sanitized HTML, image references, plain text,
CSS selection and React server markup matched before and after the update
in all 480 cases. [The cumulative regression](../../../scripts/e2e/surface-content.ts)
checks formatted text, links, lists, international characters, images and
reading back the stored HTML. The audit counts describe the advisory data
available at the time of each check.

[CodeQL flagged six locations](https://github.com/feedbackland/feedbackland/runs/157598980872)
on `256100b6`. The [recheck](https://github.com/feedbackland/feedbackland/runs/157605096895)
on `071090c7` reported no new alerts. The analysis job warned that the
large PR prevented retrieval of the complete diff. All seven automated
review threads were resolved. These checks cover different questions from
independent release review.

- Native records require exact SPDX and SLSA v1 predicate identifiers.
  Both previous distribution archives passed. Substring and suffix matches
  fail the new tests.
- Recovery accepts the pinned SDK's salted verifier format. The existing
  fingerprint, encrypted AI settings and provider key identifiers remain
  compatible. A local SDK check verified a fresh password and confirmed
  that writing it twice produces different recovery fingerprints.
- The fixture relay accepts one canonical numeric port. The runner invokes
  fixed executables and restricts shell scripts to the two recovery tools.
  A local encrypted round trip also checked interrupted copy and checksum
  failures with a space in the directory name.
- The logo editor draws decoded pixels to a canvas and crops from the original
  bitmap. A local production build passed upload, cancellation, invalid-file
  and save checks. The [earlier attachment failure](https://github.com/feedbackland/feedbackland/actions/runs/51043750767/job/157598178143)
  reproduced locally with HTTP 201 and a 10,001-character draft left intact.
  A browser trace showed Delete arriving before the editor observed the
  selection. The test now uses the editor's select-all shortcut and verifies
  the empty draft, pending upload and final submit state in sequence.
  The revised sequence passed 75 fresh Chromium contexts on a disposable
  PostgreSQL 18 board with an actual image upload each time.
