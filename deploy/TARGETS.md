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
