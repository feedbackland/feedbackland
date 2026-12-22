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

Append the exact source, signed index, platform digests, SBOM, provenance,
migration list and compatibility decision for the release. Link the real
rollback rehearsal, provider tests, supported targets, prices, restore limits
and release owner's decision. Remove the draft notice only after sign-off.
