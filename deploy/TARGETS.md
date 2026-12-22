# Render and Railway acceptance record

Both targets await public images and separate cost approval. Neither is
advertised. Use empty installations and controlled test accounts only. Save a
separate dated record for every target, image digest and attempt. Redact URL
tokens, email addresses, generated secrets, request headers and customer data.

| Target | Candidate entry | Stable entry | Verification |
| --- | --- | --- | --- |
| Render | Protected `render-rc` branch with [the candidate](render-rc.yaml) as root `render.yaml` | README button to protected `render-v1` with [the stable Blueprint](../render.yaml) | Pending both walks |
| Railway | Private, unpublished [template](railway/TEMPLATE.md) on the candidate tag | README button to the published template on `:1` | Pending both walks |

The [local configuration checks](../docs/superpowers/reviews/2026-12-22-pr10-release-rehearsals.md#nine-deployment-configurations)
use a test proxy and disposable storage. Check the real dashboard, ingress
and data recovery independently on each platform.

## Cost and recovery checks before launch

These are public terms reviewed on December 22, 2026. Capture the dashboard
quote and the actual bill for each walk. Include storage growth, outbound
traffic, backup copies and any time both the original and recovery services
run. A database backup alone cannot recover the injected auth secret.

### Render

- The [published rates for these two sizes](https://render.com/articles/railway-vs-netlify)
  give a starting estimate of **$13.30 per month** in USD. That covers
  $7 for the web service, $6 for Postgres and $0.30 for 1 GB of database
  storage. Check [current pricing](https://render.com/pricing) and any
  workspace fees separately.
- Check `diskSizeGB: 1` on the new database. [Omitting it](https://render.com/docs/blueprint-spec#disksizegb)
  selects 15 GB on the chosen plan and adds $4.20 per month at these rates.
  Verify the autoscaling setting before launch. [Storage increases cannot
  be reversed](https://render.com/docs/postgresql-creating-connecting#adding-storage).
  The 600,000,000-byte image allowance leaves the rest for PostgreSQL, rows
  and indexes. Monitor actual free space.
- [Paid database recovery](https://render.com/docs/postgresql-backups) covers
  the past three days on Hobby or seven on Pro and above. Logical exports
  last seven days. Restore to a new database and verify the endpoint before
  switching the app. Keep a separate encrypted recovery bundle off platform.
  Record whether the form even offers [free plans](https://render.com/docs/free).
  Free web services sleep after 15 idle minutes and block common SMTP ports.
  Free Postgres lacks managed backups, expires in 30 days and is deleted
  after another 14 days without an upgrade.
- The [Blueprint](https://render.com/docs/infrastructure-as-code) remains
  tied to a repository branch. Review Auto Sync separately from image
  updates. A registry push alone does not deploy the image. Test
  [Deploy latest reference](https://render.com/docs/deploying-an-image)
  with the previous digest still available for rollback.
  [Render switches routing before stopping the old process](https://render.com/docs/deploys).
  Confirm which build actually answers new requests.

### Railway

- [Hobby starts at $5 per month](https://docs.railway.com/pricing) in USD,
  including $5 of usage. Meter both services. The listed monthly rates
  are $10 per GB of RAM, $20 per vCPU and $0.15 per GB of volume storage,
  plus $0.05 per GB of outbound traffic. The subscription is a floor.
  Check the selected plan, region and usage on the dashboard.
- The [volume defaults](https://docs.railway.com/volumes/reference) are
  5 GB on Hobby and 0.5 GB on Free or Trial. Check available space before
  setting `MAX_IMAGE_STORAGE_BYTES`. The draft has no image quota. Allow
  for rows, indexes and backup headroom. Expect downtime on database
  redeploys. [Free services can sleep](https://docs.railway.com/pricing/free-plan).
- Inspect the [Backups tab](https://docs.railway.com/volumes/backups) for the
  custom pgvector service. Confirm the schedule explicitly. Daily, weekly
  and monthly snapshots are retained for 6, 27 and 89 days respectively.
  Incremental storage is billed. Manual backups are limited to half the
  volume capacity, with up to ten manual or locked backups per volume.
  Wiping the volume deletes backups. Restore into a **new service** in the
  same project and environment. Verify the copied service is private before
  applying changes. Preserve an independent encrypted copy for project loss.
- Confirm [image auto updates](https://docs.railway.com/deployments/image-auto-updates)
  are off on both services. Record the tag and observed deployment digest
  separately on restart and explicit redeploy. The behavior of `:1`
  requires observation on a real tag change. Inspect [overlap and drain
  settings](https://docs.railway.com/deployments/deployment-teardown).
  Verify the [client address header](https://docs.railway.com/networking/public-networking/specs-and-limits)
  with controlled clients before trusting it for rate limits.

## Walk the dashboard without a terminal

1. Record the UTC time, reviewer, URL of the definition, server tag and
   verified index and child digests. Check the quoted compute, storage,
   traffic, retention, sleep, free-plan selection and backup/restore costs
   against the actual dashboard before authorizing a launch. Record the
   final bill too. Do not rely on a free database for retention.
2. Launch from the intended entry, confirm PostgreSQL 18 with vector support,
   private networking and persistent storage. Verify health and cold-start
   behavior. Copy the generated setup value privately from the dashboard.
   Record only encoding, length and success. Require 64 hex digits or 44
   canonical padded base64 characters representing 32 bytes. Keep the distinct
   injected auth secret in the protected recovery inventory.
3. Open the public HTTPS address. Claim the board, remove its setup code,
   skip optional AI and post. Check the System URL and auth callback list.
   Use the workflow's `target-widget-host` artifact on a separate, controlled
   HTTPS site. Type the board origin, open the drawer, sign in, submit through
   the popover and check that the board shows the post exactly once.
   Repeat with third-party cookies blocked and on real Safari/iOS.
4. Add a custom domain and test sign-in before and after setting `APP_URL`
   to the new origin. Require the mismatched origin to fail closed. Verify
   snippets, redirect URIs, reset links, Google and Microsoft sessions and
   domain cutover. Inspect the provider's edge configuration and use two
   controlled clients to verify the trusted address. Record whether Render
   overwrites a supplied `true-client-ip` and Railway overwrites `x-real-ip`.
   Require client isolation and no public bypass of that edge.
5. Restart both services and verify the original session, post and attachments.
   Record the actual backup schedule and recovery window. Restore a verified
   encrypted backup into a **fresh** target with the original injected secret.
   Confirm login, old session continuity, attachment bytes, SMTP reset and
   provider callbacks with a controlled mailbox. Record point age and duration.
   Rehearse explicit rotation and verify revocation on an isolated copy.
6. Observe image identity under traffic before, during and after a drained
   replacement. One artifact may serve traffic at a time. Verify old-tab
   reload, stale form rejection and rollback with the prior digest. Check
   whether Railway follows or resolves a moving tag and confirm updates stay
   disabled. On Render check Auto Sync behavior and explicit image deployment.
   Record downtime and failures. Block endorsement if single-version cutover
   cannot be demonstrated. Clean up the disposable targets and verify billing.

Repeat after fixes on a new numbered candidate, retaining rc.1 as the
lifecycle baseline. Record the final anonymous stable pull and both public
button walks using the same evidence fields.

## Observe a change of build

The install walk stays in the dashboard and browser. For an additional
independent measurement during a scheduled change, a reviewer can run
[the read-only observer](../ci/observe-cutover.mjs) on a separate machine
with Node 24. Use only a disposable board you operate. Verify both releases'
[signatures and records](releases/README.md#verify-the-registry-contents)
first. Use the actual architecture and version numbers. This example is for
a future upgrade where both records exist in `deploy/releases`.

```sh
node ci/observe-cutover.mjs https://board.example.org amd64 1.0.0-rc.1 1.0.0-rc.2 180 > observations.json
```

Start before cutover. The command samples `/api/settings` on fresh HTTPS
connections, pausing one second between requests. Choose 10 to 1,800
samples to span the change. It sends no credentials, follows no redirects
and logs only timing, known build identifiers and result categories.
For rollback reverse the two versions and write a separate file.

An ordered result requires at least three observations of each expected
build with no interruption or return to the previous one. Inspect nonzero
results for outages, redirects, stale builds, wrong origins and insufficient
samples. Even during planned downtime, preserve the interrupted trace and
record service availability separately. Repeat from independent clients
and compare with provider routing logs. One client can miss mixed traffic
between samples or on a different route. The observer never approves an
upgrade or authenticates a release signature.

## Public links

Keep the README on a source build until the reviewed stable release exists.
After both candidate walks, update the table with dated evidence and identify
the pending stable walks. After the server and widget releases, verify the
protected branch and published template. Record exactly one standalone line
here in the form `Public Railway template: https://railway.com/new/template/ID`
using the actual public URL. A canonical `https://railway.com/deploy/SLUG`
is also accepted. Omit referral and tracking parameters.

Describe actual costs and backup limitations in the same README section
before the first button. Use the [Render button](https://render.com/docs/deploy-to-render)
and [published Railway template](https://docs.railway.com/templates/publish-and-share).
Replace `TEMPLATE_URL` below with the exact recorded link.

```markdown
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/feedbackland/feedbackland/tree/render-v1)
[![Deploy on Railway](https://railway.com/button.svg)](TEMPLATE_URL)
```

Run `node ci/installation-docs.mjs --published` to require both buttons and
check the reviewed distribution record. Separately verify anonymous pulls,
prices, branch protection, service identity and both actual dashboard walks.
Link the guide to the README so that only one copy of each button is live.
