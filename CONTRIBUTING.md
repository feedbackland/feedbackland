# Contributing to Feedbackland

## Local development

Use Node.js 24 and a Docker engine with Compose v2.24.4 or newer. Use an
isolated checkout with no hosted credentials. The example database listens
on loopback and uses a separate development volume.

```sh
npm ci
npm run build -w feedbackland-react
docker compose -f compose.dev.yml up -d --wait
```

Create a private `.env.local` with the following line. Adjust the port if you
set `FEEDBACKLAND_DEV_DB_PORT`. Never reuse this example password publicly.

```dotenv
DATABASE_URL=postgres://postgres:feedbackland@localhost:5432/feedbackland
```

Run `npm run dev`, open the printed URL and use the setup code from the
private server log. Boot applies migrations. Stop development with Ctrl+C
and `docker compose -f compose.dev.yml stop`. The app needs an explicit
database URL when run outside Compose.

## Schema and verification

- After changing the schema, boot a fresh disposable database. Run
  `npm run db:codegen` against that migrated database and review the diff
  in `db/schema.ts`. Check with `npm run db:codegen -- --verify`.
- After changing auth options, run `npm run db:auth-ddl` against a **second,
  empty database** using a private environment override. Compare the output
  with the pinned auth DDL in `db/migrations/0001_init.ts` and check with
  `npm run db:auth-ddl -- --verify`. Preserve the upgrade path for existing
  databases with new migrations.
- Run `npm run typecheck` and `npm run lint`. Check deployment files with
  `sh ci/validate-deployments.sh` on Linux AMD64.
- Use the [clean checkout recipe](SELFHOSTING.md#contributor-verification)
  for cumulative browser and recovery tests. Leave all real keys and dotenv
  files out. The recovery tests need Bash, GNU utilities, `age` and
  `age-keygen`. The CI runner includes them. Use a Docker host with
  working per-container memory accounting for the backfill measurement.
- To isolate drawer auth after building the same test image, run
  `node --conditions=react-server --import tsx scripts/drawer-auth-check.ts --image feedbackland:ci --artifacts artifacts/self-hosting/drawer`.
  Treat local artifacts as private until reviewed for sensitive content.

## Release checklist

This branch builds local images for verification. Keep the
[release dependency](docs/superpowers/plans/2026-10-18-self-hosted-single-tenant-implementation-plan.md#release-dependency-before-p14)
in force. The candidate version in the source tree reserves a version number.
It says nothing about tag or registry availability.

1. Complete the [acceptance plan](docs/superpowers/plans/2026-10-18-self-hosted-single-tenant-implementation-plan.md)
   through the relevant phase on the exact candidate. Check advisories for
   pinned dependencies and confirm the supported PostgreSQL and pgvector
   matrix against [upstream support](https://www.postgresql.org/support/versioning/).
2. Record Google and Microsoft sign-in on real target browsers including
   the drawer handoff. Run `curl -sI` on each provider's public sign-in page
   and record only the `Cross-Origin-Opener-Policy*` headers and date. Verify
   the handoff even if the opener is isolated. Never record authorization URLs,
   cookies, codes or tokens.
3. Check the separately authorized [provider evidence](docs/superpowers/reviews/2026-11-17-p12-integration-evidence.md),
   including the real 768-dimensional embedding response and its source
   eligibility. No push or test run authorizes paid measurement.
4. Verify the encrypted restore and rollback drill. State in the release notes
   whether every migration is backward-compatible with the previous version.
   Describe any required outage, backup and recovery steps.
5. The release owner must verify tag and package version equality, ancestry
   on `main`, CI results, native child identities, SBOM, provenance and
   keyless signature. Before the first RC, record the private edge build and
   the separate owner decision on public package visibility. An RC gets only
   its exact tag. Never replace a published version. Validate anonymous pulls
   and the real installation targets before announcing support.
