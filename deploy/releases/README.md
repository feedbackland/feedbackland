# Releasing from PR #10

Use this exception only while [PR #10](https://github.com/feedbackland/feedbackland/pull/10)
is open, ready for review, mergeable and free of auto-merge. The exception changes
which source commit can be tagged. Every [release checklist](../../CONTRIBUTING.md#release-checklist)
and [phase gate](../../docs/superpowers/plans/2026-10-18-self-hosted-single-tenant-implementation-plan.md)
still applies. P00 is deferred and paid P12 work is paused. Approval of this
procedure gives no authority to publish a particular version, change package
visibility, contact customers or merge.

## Protect the source and both destinations

From a clean full clone of the reviewed integration branch, use Node 24 and
GitHub CLI authenticated as a repository administrator. Verify the two owner
accounts in the [operator record](../retirement/RECORD.md) first. Run the
following commands once for missing settings.

```sh
node ci/release-rules.mjs --create
node ci/release-environment.mjs server --create
node ci/release-environment.mjs widget --create
```

These commands create missing settings and stop on conflicting settings.
They never relax a rule or create a release. On partial failure, inspect
[the rulesets](https://github.com/feedbackland/feedbackland/settings/rules)
and [environments](https://github.com/feedbackland/feedbackland/settings/environments).
Finish missing environment policies there before retrying verification.
Run the same three commands **without** `--create` before issuing any tag.

- Block force pushes and deletion on `single-tenant-self-hosting`. Keep
  fast-forward integration commits on this branch. Restrict creation of
  `server-pr10-edge-*`, `server-v*` and `feedbackland-react@*` to the two
  designated owners. A separate rule blocks tag updates and deletions for
  everyone. [GitHub hides bypass lists from read-only clients](https://docs.github.com/en/rest/repos/rules#get-a-repository-ruleset).
  The administrator check requires the full lists. Actions checks active
  policies and enforces the actor IDs independently.
- Require owner review in `server-release` and `widget-release`, prevent
  self-review and disable administrator bypass in Settings. Allow only the
  configured server branch and tags or widget tags, respectively. Verify
  the [npm trusted publisher](../../CONTRIBUTING.md#react-widget) separately.
- A Git tag runs the workflow from that commit. Review changes to CI,
  permissions, action pins and publication scripts before creating any tag.
  Keep all other workflows free of publish credentials.

Changes to the release guards on the protected integration branch run a
[read-only access test](../../.github/workflows/release-access.yml) with the
server guard's Actions permissions. This checks API access before an immutable
tag is at risk. Review any failure before proceeding. A package lookup can
return 404 for an inaccessible package. Verify the actual registry state as
an owner. The test has no deployment environment or write permission and
cannot substitute for the live checks on a tag.

## Authorize one exact version

1. Check out the current `single-tenant-self-hosting` head. Include the current
   `main` in its history. Wait for both `ci.yml` runs to finish. All six
   jobs on each must succeed in the latest attempt. The [acceptance check](../../ci/release-acceptance.mjs)
   matches the push SHA and the PR merge SHA, parents and tree. Rerun **all**
   jobs if necessary. A passing subset cannot authorize a release.
2. After reviewing this exact revision, the primary owner `@feedbackland`
   submits an **Approve** review on #10. Use one line from the table below
   as the entire review body. Replace each `SHA` with the same full lowercase
   40-character commit ID and `N` with the candidate number. Check that
   auto-merge is off **before** reviewing. The review must identify the
   current PR commit and follow both passing runs. A generic approval,
   comment or earlier approval cannot be reused.
3. Before pushing, run `node ci/release-source.mjs preflight <tag>` with
   the actual Git tag. This reads the checkout, remote refs, environments,
   [rules](../../ci/release-rules.mjs), CI and [review](../../ci/pr10-release.mjs).
   Confirm registry state and prerequisite records separately. If a check
   fails, stop before creating the immutable tag.
4. Either designated owner can push **one new lightweight tag** pointing at
   the approved SHA. Keep the PR head fixed until the workflow finishes.
   The other owner inspects the exact workflow, SHA, review, prior signatures,
   package visibility and deployment request. Approve only that protected
   environment deployment. Inspect each subsequent request independently.
   Branch pushes and pull requests never enter this exception.

| Git tag                        | Exact approval text                          | Required evidence                                                                      |
| ------------------------------ | -------------------------------------------- | -------------------------------------------------------------------------------------- |
| `server-pr10-edge-SHA`         | `PR #10 private server-pr10-edge-SHA SHA`    | First private build only, server version `1.0.0-rc.1`, no existing package             |
| `server-v1.0.0-rc.1`           | `PR #10 public server-v1.0.0-rc.1 SHA`       | Reviewed `pr10-edge.json`, authorized visibility change and anonymous signed edge pull |
| `server-v1.0.0-rc.N` for N ≥ 2 | `PR #10 public server-v1.0.0-rc.N SHA`       | Retained signed `1.0.0-rc.1.json` and lifecycle result                                 |
| `server-v1.0.0`                | `PR #10 public server-v1.0.0 SHA`            | Same baseline and all stable gates including P00                                       |
| `feedbackland-react@3.0.0`     | `PR #10 public feedbackland-react@3.0.0 SHA` | Signed stable `1.0.0.json` and an anonymous pull of the major alias                    |

## Verify the registry contents

On each native runner, acceptance uploads the local layout by digest to a
temporary registry bound to loopback. A disposable key signs the index with
no external signing or logging service. Acceptance verifies that signature,
rejects the unsigned child and checks the downloaded contents. This rehearsal
cannot establish a public signature or authorize a release.

The protected publisher pulls the combined index by digest before signing.
The [anonymous check](../../ci/verify-published.sh) verifies the workflow
identity, issuer and source commit before downloading either architecture.
Both paths hash the original index bytes, the manifests, configurations and
layers, check each attestation's subject and inspect the SPDX inventory and
BuildKit provenance. They also recompute each standalone build identity and
manifest hash. A mismatch stops the workflow. Preserve the failed run and
investigate before requesting another release.

## Preserve evidence between releases

Before tagging each candidate, follow the [measurement source check](../../docs/superpowers/reviews/2026-11-17-p12-integration-evidence.md#source-eligibility-between-releases).
Keep a full history and the protected tags. Run the measured check again on
the exact candidate image, including after a version-only promotion. Keep the
private report and receipts outside the repository and CI artifacts.

- For the first private build verify the GHCR package is private and linked
  to this repository. Compare the signed index, children and build identities
  in the server workflow artifact. Commit only the reviewed `release-record.json`
  as `deploy/releases/pr10-edge.json` on #10. Keep the review and workflow links.
  [GHCR creates new packages privately](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#publishing-container-images).
  Obtain and record a **separate, irreversible visibility decision**. Only the
  owner can make the package public. The workflow never changes visibility.
  Run `bash ci/verify-published.sh edge` without registry credentials before rc.1.
- For each public version, record the exact artifact under its version here.
  Preserve the rc.1 baseline permanently. Every record commit requires new
  acceptance and approval for the next tag. Follow the [lifecycle procedure](../../CONTRIBUTING.md#lifecycle-verification)
  and [retirement sequence](../retirement/RUNBOOK.md#stable-release).
- Actions rechecks the live PR, tag, CI, review, environment and relevant
  package visibility at publication boundaries. Dismiss the release review
  and cancel the run to stop work. Inspect partial uploads before any retry.
  Never move or reuse a tag, overwrite a version or force a failed gate.
  A partial publication requires owner reconciliation.
- Closing #10 ends this exception. Remove the special edge trigger and its
  matching environment and ruleset patterns together when retiring the code.
  Remove the [PR-specific access check](../../.github/workflows/release-access.yml)
  at the same time.
  Keep the released Git tags protected and preserve the ordinary main rules.

See GitHub's [push event](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#push),
[review records](https://docs.github.com/en/rest/pulls/reviews#list-reviews-for-a-pull-request)
and [workflow approval history](https://docs.github.com/en/rest/actions/workflow-runs#get-the-review-history-for-a-workflow-run).
