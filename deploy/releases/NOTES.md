# Feedbackland server 1.0 and React widget 3.0

**Draft for release review.** Images, signed tags, managed installs and
widget publication await verification. Use [the source build](../../README.md)
for disposable testing. Do not send these notes as a shutdown notice.

## What changes

One installation hosts one board. Set up the first administrator with the
private one-time setup code. Posts, attachments, settings and identity data
stay in PostgreSQL. Password sign-in and core feedback work without a hosted
Feedbackland account or an AI key. Review the [configuration and data flows](../../SELFHOSTING.md)
before enabling social sign-in, email or optional AI features.

Start with an empty database running a supported PostgreSQL version and
pgvector. The bundled PostgreSQL 18 volume mounts at `/var/lib/postgresql`.
There is no in-place conversion of a hosted board. Keep any private exports
separate. Existing hosted users receive a separate service notice and export
instructions from the owner.

## Embedding

Pass the board's HTTPS origin as `url` in the [React widget](../../feedbackland-react/README.md).
Remove the hosted identifier and path. Allow the board in the host's
`frame-src` and `connect-src` directives. The popover sends only the
description. Version 2.11 and later 2.x widgets can use a root URL with
server 1.x during migration. Older versions require an upgrade.

The 2.x popovers clear their status 100 ms after opening. A submission
that fast may lose the acknowledgement. Check the board before retrying.

## Database changes in the first candidate

This is the first self-hosted release series. There is no supported
previous release to roll back to on a fresh install. Do not start a hosted
binary or an arbitrary development build against this database. For an
existing test installation, take an encrypted backup and verify a restore
before upgrading. Replacing the binary cannot restore expired reset links,
discarded settings or deleted votes.

The [migration registry](../../db/migrations/index.ts) runs in order on
startup. The following list is for the current 1.0.0-rc.1 source.

| Migration | Effect on the board |
| --- | --- |
| `0001_init` | Creates the single-board schema, accounts, content, settings and vector indexes. Start with an empty database. |
| `0002_password_recovery` | Expires outstanding password-reset grants and records their issuer for new grants. Request a fresh reset link. |
| `0003_ai_dispatch` | Adds configuration and check counters and clears old AI checks and credit-wait state. Recheck AI in Settings. |
| `0004_moderation_coverage` | Adds partial indexes for posts and comments awaiting full moderation. |
| `0005_insight_members` | Records insight versions and ordered post membership, backfills valid IDs and maintains them on changes. |
| `0006_ai_onboarding` | Adds storage for an AI key change that can be undone. |
| `0007_search_relevance` | Extends the usage ledger to include search relevance requests. |
| `0008_query_search` | Moves the old preference into the query-only setting and prevents re-enabling excerpt sharing through the old option. |
| `0009_content_integrity` | Locks content and vote tables for repairs, identifies status changes conservatively, removes orphaned votes and reconciles counts. |
| `0010_discussion_index` | Replaces the old discussion index with one for non-status comments on a specific post. |
| `0011_post_scoped_discussion_index` | Repairs test databases that ran the earlier form of 0010. Reuses the correct index on fresh installs. |

Allow time for index creation and the data repairs. The CI-only
`9999_v3_probe` is absent from the shipped migrations. For later versions,
compare the registry and migration contents with the signed predecessor.
Record the actual changes and test the rollback decision below before
approving the release.

## Upgrade and rollback

Use the approved signed digest, the same architecture and one app artifact
across replicas. Back up the database and encrypted integration inventory.
Verify a restore and retain the prior image, secrets and database volume.
Schedule downtime. Drain writes and stop **all** old replicas before
starting the replacement. Wait for readiness and verify setup state, login,
attachments, posting and client reload before reopening traffic.

For a compatible additive change, stop the replacement and restart the
previous immutable image. Check the newer-database warning, data and clients.
If the prior version is incompatible, keep writes stopped and recover to a
separate database from a validated backup. Account explicitly for any new
writes. Never run two PostgreSQL majors on one data directory.

## Before publication

Reconcile the migration list with the exact source. Append that source,
the signed index, platform digests, SBOM, provenance and compatibility
decision for the release. Link the real
rollback rehearsal, provider tests, supported targets, prices, restore limits
and release owner's decision. Remove the draft notice only after sign-off.
