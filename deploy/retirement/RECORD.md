# Hosted retirement record

The release owner designated `@feedbackland` as primary and `@DavidCnoops` as backup on December 1, 2026. P00 is in progress. [Primary owner](https://github.com/feedbackland) · [Backup owner](https://github.com/DavidCnoops) · [Release PR #10](https://github.com/feedbackland/feedbackland/pull/10)

## Before the first release merge to `main`

| Requirement | Dated evidence and outstanding work |
| --- | --- |
| Hosted Git deployments | On December 1 at 10:06 UTC the authorized operator disconnected `feedbackland/feedbackland` from Vercel project `feedbackland-org/feedbackland`. Vercel reported an empty Git link, the same ready production deployment of `be7fada3`, and the same verified wildcard domain. The preceding push of `cc03d757` had received a Vercel status at 08:51 UTC. [Previous GitHub commit status](https://api.github.com/repos/feedbackland/feedbackland/commits/cc03d757eacdfb89277ecd23d5de63be7a9ec39f/status) · [Production deployment record](https://api.github.com/repos/feedbackland/feedbackland/deployments/7121090104/statuses) |
| Push after disconnection | GitHub received integration commit `c2d89b4e` at 10:10 UTC and started both the branch and PR #10 workflows. At 10:15 UTC it showed zero Vercel statuses, Vercel checks or deployment records for that commit. Vercel's deployment search found the preceding ready preview for `cc03d757` and zero deployments for `c2d89b4e`. The project still served the same production deployment. [Branch run](https://github.com/feedbackland/feedbackland/actions/runs/46623830351) · [PR run](https://github.com/feedbackland/feedbackland/actions/runs/46623842190) · [Commit statuses](https://api.github.com/repos/feedbackland/feedbackland/commits/c2d89b4ed6a83b8a7ba1e4cb2309c79c50b88906/status) |
| Hosted availability | At 10:01 and 10:06 UTC on December 1, HTTPS HEAD requests returned 308 at `feedbackland.com`, 200 at `api.feedbackland.com` and 200 at `demo.feedbackland.com`. Both observations used the same public routes. |
| npm account | On December 1 at 10:31 UTC the release owner confirmed in the private release conversation that the `feedbackland` npm account had verified an address outside `feedbackland.com` and enabled two-factor authentication. The earlier public package snapshot listed `feedbackland-react@2.12.1` as latest and still showed the hosted-domain maintainer contact. The owner confirmation covers the account settings. [npm registry](https://registry.npmjs.org/feedbackland-react) |
| Domain continuity | On December 1 at 10:36 UTC the release owner confirmed in the private release conversation that Namecheap auto-renew was on, the payment method was current and the backup contact was confirmed. `@feedbackland` will keep the domain registered and check renewal, billing and parking every October 1, starting October 1, 2027. `@DavidCnoops` is the successor. The .com registry separately reported expiration on November 13, 2027 at 13:47:35 UTC. [Registry record](https://rdap.verisign.com/com/v1/domain/feedbackland.com) |
| Hosted signup freeze and notice | On December 1 the release owner deferred the signup freeze. A read-only browser check of the public hosted signup page showed the “Create platform” form. The freeze deployment, delivered notice, export delivery method and UTC export/shutdown dates remain open. Allow at least 30 calendar days from actual notice to both the export deadline and shutdown. Track export requests, decisions, delivery, retention and deletion privately. [Hosted signup page](https://get-started.feedbackland.com/) |
| Hosted credentials | On December 1, 2026 at 11:50 UTC the hosted credentials moved to operator-controlled encrypted storage outside the Git worktrees. A fresh process under the operator’s account decrypted the saved copy and matched every byte before the checkout copy was removed. A check for environment files in the original and release checkouts then found only the tracked public templates. Private custody receipt `P00-20261201-CUSTODY`. [Local isolation evidence](../../docs/superpowers/reviews/2026-10-18-p01-foundations-evidence.md#p00-boundary) |

The private Vercel verification receipt has SHA-256 `b7fcf6a413b468489cb476ee9ed807a4eae0713958c66755f44d7f5bda70b2c8`. It records the serving deployment check, public HTTP responses, a previous preview as a positive control, and two subsequent integration pushes with zero Vercel deployments at the recorded observation times.

## Continuing ownership

The [owner designation](https://github.com/feedbackland/feedbackland/commit/c2d89b4ed6a83b8a7ba1e4cb2309c79c50b88906)
and [December 1 commitment](https://github.com/feedbackland/feedbackland/commit/db34b5e903539774b6c69b292721c4ddd81ba396)
cover the period after shutdown. The December 22 review matched both GitHub
accounts to the IDs in the [release policy](../../ci/release-environment.mjs).

| Responsibility | Accountable owner | Backup and successor | Review |
| --- | --- | --- | --- |
| Keep `feedbackland.com` registered, Namecheap auto-renew on, payment current and backup contact reachable | `@feedbackland` | `@DavidCnoops` | At cutover and every October 1 from 2027 |
| Maintain DNS, wildcard TLS, the parking service and its billing. Test the old drawer, API and CORS responses | `@feedbackland` | `@DavidCnoops` | At cutover and every October 1 from 2027 |

Keep coverage continuous between reviews. Check failed renewals and expiring
certificates as they arise. Before an owner leaves, confirm that the successor
can access the registrar, DNS and parking controls, transfer billing and
record the new primary and backup here. At each review record UTC time,
reviewer, outcomes, next due date and a private receipt reference. Keep
payment details and recovery contacts out of Git.

This records the assignment. The cutover check and first annual check are
still due. Neither a renewal nor the switch to parking is recorded here.

## At retirement

P17 records the actual UTC parking switch, the legacy widget and API responses, 2.x package deprecation, completion of exports and hosted credential revocations. The owners retain responsibility for the domain, parking and billing after shutdown. Keep customer records, personal contact details and credentials private. [Retirement sequence](../../docs/superpowers/specs/2026-09-13-self-hosted-single-tenant-design.md#0--retiring-the-hosted-product)

The [release and retirement runbook](RUNBOOK.md) covers the isolated signup overlay and the parking origin. The local browser fixture verified the readiness message, preflight and HTTP 410 on December 22, 2026. Production signup, notice, export, parking and revocation evidence remains outstanding.

On the same date, the [published 2.12.1 client test](../../ci/legacy-widget.mjs)
passed three local Chromium runs against the parking origin. Each run
observed the loading screen before releasing the frame, a ready message
from that frame, the retirement text and removal of the loading screen.
The original popover sent one synthetic post, read HTTP 410 and displayed
its failure message. The browser stayed offline. A changed archive failed
the [integrity check](../../docs/superpowers/reviews/2026-12-22-release-readiness.md#npm-publisher-and-package)
before loading the client. Repeat with real DNS and TLS at cutover.
