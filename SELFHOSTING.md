# Self-hosting Feedbackland

Run your own feedback board. Your data, your domain, your costs.

> **Implementation status:** The current candidate includes AI onboarding, active status, transactional boot, one-time setup,
> email sign-in/out, comments/voting and session-scoped administration. The drawer
> uses its own signed bearer session; a first-party administrator cookie never
> grants it administrative rights. Social sign-in, password reset and operator
> recovery are available. Posts, comments and logos can include images stored in PostgreSQL.
> Optional OpenRouter moderation, generated post titles and draft improvements are available.
> Board and Activity search support exact text and optional semantic matching. Administrators can generate background insight reports. Opt-in scheduled backups are available for the bundled database. Published images and one-click hosting still require release acceptance.
> Use a new disposable database and an isolated checkout without hosted credentials.

## Run it with Docker

Use Docker Engine with Compose or Docker Desktop running Linux containers. Build the image from the same checkout as the Compose file. Build locally until the image is published. For deployment definitions, see [Deployment templates and replicas](#deployment-templates-and-replicas).

```bash
git clone --branch single-tenant-self-hosting https://github.com/feedbackland/feedbackland.git
cd feedbackland
docker build --tag feedbackland:dev .
FEEDBACKLAND_IMAGE=feedbackland:dev docker compose -p feedbackland-demo up
```

After the candidate merges into `main`, omit `--branch single-tenant-self-hosting` when cloning. In PowerShell, after cloning, entering the checkout and building the image, start the board with these commands.

```powershell
$env:FEEDBACKLAND_IMAGE = 'feedbackland:dev'
docker compose -p feedbackland-demo up
```

Open `http://localhost:3000/setup`. Enter the one-time setup code from the private app log, the product name and the first administrator’s name, email and password. Run `docker compose -p feedbackland-demo down` to stop the board. The project keeps its data volume across restarts.

### External PostgreSQL

Use `compose.external-db.yml` **instead of** `compose.yml` for a new, empty
PostgreSQL database with pgvector available. The app runs its migrations on
startup. The database owner manages backups and recovery. Keep the candidate
away from hosted data.

Build `feedbackland:dev` as above. In a separate checkout with a new project
name, create a private `.env` beside the Compose files. Replace the sample
connection string with the URL for the new database. Percent-encode reserved
characters in the username and password. For a private certificate authority,
set `DATABASE_SSL_CA` to its PEM certificate in the same file.

```dotenv
COMPOSE_FILE=compose.external-db.yml
FEEDBACKLAND_IMAGE=feedbackland:dev
DATABASE_URL=postgres://board:replace-me@db.example.com:5432/board?sslmode=verify-full
```

Run `docker compose -p feedbackland-external config --services` and confirm
that it lists only `app`. Then run `docker compose -p feedbackland-external up -d --wait`.
Use that same project name for subsequent commands. Keep the setup code in
the app logs private. Without the HTTPS overlay, the app publishes port 3000.
For an internet-facing test, configure HTTPS before starting the project.

### HTTPS with Caddy

Use Docker Compose 2.24.4 or newer. Point a hostname at the host and make
TCP ports 80 and 443 available to Caddy. UDP 443 enables HTTP/3. In the
project's private `.env`, set the hostname without a scheme, port or path.
For the bundled database, use these values.

```dotenv
COMPOSE_FILE=compose.yml:compose.tls.yml
DOMAIN=feedback.example.com
FEEDBACKLAND_IMAGE=feedbackland:dev
```

For external PostgreSQL, keep the database settings above and set
`COMPOSE_FILE=compose.external-db.yml:compose.tls.yml`. On Windows use
`COMPOSE_PATH_SEPARATOR=;` and separate the file names with `;`.

Run `docker compose -p feedbackland-demo up -d --wait` using your chosen
project name. Check `docker compose -p feedbackland-demo ps`. Only Caddy
should publish host ports. Open `https://feedback.example.com/setup` at
your own hostname. Caddy stores certificates in the `caddy_data` volume.
The overlay sets `APP_URL` and forwards the client address to the app.
Update registered sign-in callbacks and any embedded board URLs after a
hostname change.

Keep both files in `COMPOSE_FILE` for upgrades and restarts. Specifying
only the base file with `-f` can expose the app directly on port 3000.
Keep the same project name and database settings to retain the same data.

### Deployment templates and replicas

This candidate runs as UID/GID 1000 with a read-only root. Provide writable
temporary storage at `/tmp` and `/app/.next/cache`. Start with a sizing
target of 1 GB of RAM and 1 vCPU for app and database together, then measure
your workload. The CI log line `P13_BACKFILL` reports the highest simultaneous
sum of app and database memory samples during a browser journey with 1,000
seeded posts and active indexing. It excludes test infrastructure. A sampled
peak cannot guarantee a memory limit under other loads.

**Replicas and upgrades.** Use one immutable Linux **child digest**, one
architecture and identical settings across all replicas. Never mix AMD64
and ARM64 behind one load balancer. Separate builds from the same commit
can have different Next.js identities and Server Action keys. Drain and stop
every old replica, take a recovery bundle, start the new digest, wait for
`/api/health` and reopen traffic. Allow downtime. Avoid rolling upgrades and
mixed-version routing. Keep a single-instance host stopped for replacement
unless you have verified an atomic cutover for new requests. Reload a stale
tab or drawer before continuing and check whether your last edit succeeded
before submitting again. Re-enter sensitive setup or recovery fields.

**Kubernetes.** The [template](deploy/kubernetes.yaml) needs a verified,
published multi-architecture index. The placeholder prevents accidental use
before publication. Check the release signature and recorded child digests
first. The renderer selects a single Linux child and its matching node
architecture. It does not verify signatures. Use a private, mode-0600
environment file in the intended namespace with `DATABASE_URL` for external
PostgreSQL and the other operator settings, including `APP_URL`. Keep it out
of version control.

```sh
node scripts/render-kubernetes.mjs "$verified_index_digest" amd64 > board.yaml
kubectl create secret generic feedbackland-config --from-env-file="$private_env"
kubectl apply --dry-run=server -f board.yaml
kubectl apply -f board.yaml
```

For an ARM64 cluster, use `arm64` instead. Review the rendered image digest
and architecture together. Restrict access to Secrets and enable encryption
at rest. The Deployment uses `Recreate`, a 1,050-second TCP startup allowance,
TCP liveness and HTTP readiness. A database outage removes an unready pod
from service without turning the database into a liveness check. Adapt the
[optional Ingress](deploy/kubernetes-ingress.yaml) hostname, TLS Secret and
controller before exposing the service. See the [Kubernetes probe guide](https://kubernetes.io/docs/concepts/workloads/pods/probes/).

**Managed targets.** The [Render candidate](deploy/render-rc.yaml),
[future stable Blueprint](render.yaml) and [Railway template instructions](deploy/railway/TEMPLATE.md)
are for review. The image references reserve future releases. Do not start a
paid deployment from these files until the corresponding image exists and
the project owner has approved the cost. The Render example budgets 768 MB
combined, below the sizing target. At the [December 22 rates](deploy/TARGETS.md#cost-and-recovery-checks-before-launch),
the Render example starts at $13.30 per month with 1 GB of database
storage. Railway Hobby starts at $5 per month including $5 of usage.
Check the current quote, storage, backup retention and recovery charges
before deploying. Keep a separate encrypted copy and the original auth secret.
The deployment walkthroughs, live secret generators, provider headers and
upgrade behavior still require verification on real targets.

Use an upstream-supported PostgreSQL major with pgvector available. The
candidate checks PostgreSQL 15 and 18 and rehearses the 17 to 18 upgrade.
Recheck the [PostgreSQL support table](https://www.postgresql.org/support/versioning/)
at each release. Test a new provider on a disposable database before moving
a board. For Neon, use its direct hostname with `sslmode=verify-full` and
the verified CA chain. A private-CA fixture alone cannot establish Neon
compatibility.

### Contributor verification

Use a Linux Docker host with per-container cgroup memory accounting. The recovery tests also use Bash, GNU utilities, age and age-keygen. See [Contributing](CONTRIBUTING.md) for the development setup.

Use an isolated checkout without hosted dotenv files or credentials. The
committed Compose file mounts the Postgres 18 parent data directory correctly
and owns its database volume. Use only a new disposable database at this stage.

From that checkout, with Node 24 and a Linux Docker engine:

```bash
export SOURCE_COMMIT="$(git rev-parse HEAD)"
npm ci
npm run build -w feedbackland-react
npm run typecheck
npm run build
docker build --build-arg SOURCE_COMMIT="$SOURCE_COMMIT" --tag feedbackland:ci .
npx playwright install --with-deps chromium firefox webkit
npm run verify -- --phase 6 --image feedbackland:ci --artifacts artifacts/self-hosting
```

Phase 6 is the cumulative candidate check run by CI. It uses local fixtures for provider traffic. For a live release measurement, follow the [private review and measurement procedure](docs/superpowers/reviews/2026-11-17-p12-integration-evidence.md#measurement-procedure). Use `npm run review:ai -- --report /private/report.json` for the offline heading and cost review. To verify independently approved live measurements against the built image, add both `--calibration-report /private/report.json` and `--calibration-approval /private/heading-approval.json` to the same phase-6 command. Use a clean checkout and check [source eligibility between releases](docs/superpowers/reviews/2026-11-17-p12-integration-evidence.md#source-eligibility-between-releases). Repeat measured verification on each exact image after any eligible documentation, record or version change. Keep all review files private. Hosted transition checks and P12 operator evidence require separate sign-off.

Run the full browser matrix on Linux; CI uses Ubuntu 24.04. The Windows
Playwright WebKit 1.64.1 port was observed to send cookies despite
`credentials: "omit"`. This is reproduced by a plain Fetch test without
Feedbackland. The server also discards ambient cookies on explicitly embedded
requests, and the Linux cookie-isolation assertion remains mandatory.

The verification runner uses only its own temporary Compose project, database,
ports and volumes, and removes them afterward. It does not read your `.env`.
It migrates fresh databases and checks the root board, public API/CORS,
restart persistence, rollback/retry, simultaneous boots, schema/revisions,
serialized admin query invariants, TLS and source/import boundaries. Its PG15/18,
vector/halfvec, extension-schema and transaction-pooler fixtures are pinned.
The injected-secret logging check includes removing the injection on restart.
The cumulative phase-5 run also checks real setup, email flows in Chromium,
Firefox and WebKit, cookie/bearer isolation, avatar preservation, immutable
session scope, absolute admin age, final-write revalidation, invite consumption,
CSRF, failed-password throttles and rollback compensation. HTTPS mock OIDC,
COOP and Helmet fixtures exercise real popup callbacks and polling in all three
engines; Mailpit checks actual reset delivery. Two replicas exercise discovery
retry/cancellation, and PostgreSQL faults exercise interrupted recovery. Phase 5 also exercises attachment uploads, quotas across two replicas,
image lifetimes and recovery into two fresh databases. Real Google/Microsoft and Safari
device checks remain release work.

The separate development smoke check also owns its database and chooses free
ports; it never stops an existing Postgres service:

```bash
node --import tsx scripts/e2e/dev-smoke.ts
```

Boot runs in Next instrumentation in both modes. Do not run a separate migration
command. For schema development, `npm run db:auth-ddl` needs its **own empty
database**, and `npm run db:codegen` needs the migrated application database;
both accept `DATABASE_URL` or the isolated checkout's `.env.local`. Their
`-- --verify` mode compares output and fails on drift. Never run the auth-DDL
command against the application database. The migration sequence supports upgrades from previous candidate databases.

If you customize `POSTGRES_PASSWORD`, use URL-unreserved
characters (`A-Z`, `a-z`, digits, `-._~`) or also set `DATABASE_URL` with the password
percent-encoded. Keep the password in the URL and the database service consistent.

## Images and storage

Anyone who can post on a configured board can upload an image. Attach a file,
paste an image, or drop it into the editor. The editor accepts source files up
to 25 MB, resizes photos to a longest edge of 2,000 pixels, and shows an upload
indicator until the attachment is ready. GIFs retain their animation. Browser
re-encoding generally removes photo metadata. Direct uploads and untouched GIFs
can retain EXIF, including location. Remove sensitive metadata before sharing.

The server accepts static PNG, JPEG and WebP, and GIFs with at most 100 frames,
60 seconds of declared animation and 40 million canvas pixels across frames.
Every image must fit within 10,000 pixels per side and 40 million pixels. These
are container checks. The server stores and serves the accepted bytes.

| Environment variable | Bytes | What it limits |
| --- | ---: | --- |
| `MAX_IMAGE_BYTES` | 4,000,000 by default | Encoded file. Set between 1 and 4,000,000. |
| `MAX_PENDING_IMAGE_BYTES` | 200,000,000 by default | Combined bytes in unattached uploads. Zero prevents new uploads. |
| `MAX_IMAGE_STORAGE_BYTES` | Unlimited by default | Combined stored attachment bytes. Allow additional database space for other data, indexes and backups. |

Apply the same limits to every replica. Admin → System shows current total and
unattached bytes. Reclaiming requires a preview and confirmation in a fresh
first-party administrator session. Unsubmitted drafts can lose reclaimed
attachments. Hourly cleanup removes unattached uploads older than 24 hours.
Removing an image during an edit can delete it immediately if the pending limit
is full. Deleting a post or comment removes attachments that lose their last
reference. Shared images and the current logo survive. An already cached public
image can remain visible for up to one day.

## Backups and private restore

The database contains accounts, posts, comments, logo and attachment bytes.
Keep the archive private. Store a separate protected copy of your configuration,
including any injected `BETTER_AUTH_SECRET`, provider credentials and mail
settings. Keep both copies outside the database volume.

Use the backup helper from this checkout in a POSIX shell. Give it the exact title shown on the board and an existing private destination on the host. It makes a new directory per run, checks the source board, reads back the full custom-format archive and records its SHA-256. A failed run leaves earlier backups available.

For the bundled database, use the same Compose project, directory and Compose files that started the board. The helper reads the running app's database coordinates and selects that project's database service. Substitute your own project and title below.

```sh
project=feedbackland-demo
archive=$(sh scripts/backup-board.sh compose "$project" 'My feedback board' "$HOME/private-backups") || exit 1
cat "$archive/source.json"
```

For an external database or a custom connection, configure a private libpq service in `pg_service.conf` with the host, port, database, role and TLS settings from the app's effective `DATABASE_URL`. Supply the password through a protected passfile. Use compatible PostgreSQL client tools on the host. Verify the endpoint and database independently against the running deployment, especially when cloned boards share a title.

```sh
archive=$(sh scripts/backup-board.sh service feedbackland-source 'My feedback board' "$HOME/private-backups") || exit 1
cat "$archive/source.json"
```

Check the database, board title, setup timestamp and vector schema in that inventory before accepting the archive. The backup contains PostgreSQL's consistent snapshot at dump time. For a **planned cutover**, put the source in maintenance, drain requests and stop every writer, including app replicas, background jobs and other database clients. Take the final dump through the verified libpq service while the apps are stopped. Keep writers stopped until the destination is verified and traffic has switched. Record source table counts, image IDs and SHA-256 hashes, image references and the logo during that same quiet interval. Keep the source database for rollback.

For **incident recovery**, record which archive and recovery time you selected. Changes after that snapshot require separate recovery. Use a fresh target and the inventory from that recovery point. Verify the archive checksum after copying it and before restoring.

```sh
(cd "$archive" && sha256sum -c sha256.txt) || exit 1
```

On macOS use `shasum -a 256 -c sha256.txt`. Restore into a new private database on the intended cluster, using compatible PostgreSQL and pgvector versions and a restore client at least as new as the dump client. For the bundled service on the selected project, this example assumes the source vector schema is `public` and the target database name is unused.

```sh
(
  set -eu
  docker compose -p "$project" exec -T db createdb -U postgres feedbackland_restore
  docker compose -p "$project" exec -T db pg_restore -U postgres -d feedbackland_restore --no-owner --no-privileges --no-comments --single-transaction --exit-on-error < "$archive/feedbackland.dump"
)
```

If the source used a custom application schema, take its name from `source.json` (`applicationSchema`). Configure the restored application's role or database to use that schema first on its search path before starting the app. In service mode, configure the backup service with the same application search path.

For an external target, create a new empty database and a separate protected libpq service pointing to it. Verify its endpoint and database, then run `pg_restore --dbname='service=feedbackland-restore' --no-owner --no-privileges --no-comments --single-transaction --exit-on-error < "$archive/feedbackland.dump"`.

If the target already provides pgvector in a different schema, have the extension owner move it to the recorded source schema before running the restore. If you created that schema on the target, use the archive inventory with `pg_restore --use-list` and omit only that schema's already-created entry. Stop if relocation is unavailable. Compare counts, hashes, references and the logo before starting the app or housekeeping. Set the restored app's `DATABASE_URL` to the new database, restore the original secrets and start it privately. Verify an existing account can sign in and that its attachments render before switching traffic.

### Scheduled backups for the bundled database

After setup, use the same project and app image as your running board. Set
`FEEDBACKLAND_IMAGE` in the private project `.env` for repeated commands.
Create an empty private directory on reliable local storage owned by the
backup user. The example uses a non-root Linux account. Record its numeric
UID and GID in `.env` if they differ from 1000.

```sh
project=feedbackland-demo
mkdir -m 700 backups
export BACKUP_UID="$(id -u)" BACKUP_GID="$(id -g)"
docker compose -p "$project" --profile backup up -d backup
docker compose -p "$project" logs backup
```

Look for a new `Verified backup` entry and a matching mode-0600 file.
The first dump starts immediately. The next starts after the interval
following completion. Run one scheduler per directory. The profile uses a
directory lock, a same-directory temporary file, a full archive read and
atomic rename. A dump, verification or rename failure leaves earlier dumps
alone and waits the full interval. Check your logs, free space and the age of
the newest file externally. The service exits on invalid settings. Correct
the cause and start it again, including after a Docker host restart.

| Variable | Default | Meaning |
| --- | --- | --- |
| `BACKUP_INTERVAL_HOURS` | 24 | Hours between runs, 1–168 |
| `BACKUP_KEEP` | 14 | Successful local dumps retained, 1–365 |
| `BACKUP_UID`, `BACKUP_GID` | 1000 each | Numeric owner of the private directory |

Use positive decimal integers without leading zeros. Explicitly empty
intervals and counts fail validation. A custom `DATABASE_URL` requires the
libpq service procedure above. A local copy cannot protect against loss of
the host. Keep a separate encrypted recovery set.

### Encrypted off-host recovery

Use a trusted Linux operator host with Bash, Node.js 24, GNU utilities,
[age](https://github.com/FiloSottile/age) and [OpenSSH](https://man.openbsd.org/scp).
These tools run outside the app. Use a private, encrypted workspace. Take a
fresh verified archive with `scripts/backup-board.sh` as above. Before a
cutover, record the UTC snapshot time while all writers are stopped.

1. Export a completed installation's private inventory from the secret manager
   to `inventory.json` in a separate mode-0700 directory. Use mode 0600 for
   that file. Include the following JSON fields.
   - `appVersion` and `appImage` identify the running version and immutable
     image. Also record the Compose files, project, volume and database image.
   - `authSecretSource` is `database` or `injected`. In the latter case,
     `environment` must include the original `BETTER_AUTH_SECRET`.
   - `environment` is an object containing the remaining deployment settings
     and injected credentials, including database, TLS, OAuth and SMTP values.
     Exclude `SETUP_CODE` and `RECOVERY_CODE`. A stored AI key is already
     encrypted in the dump. Keep a provider reconnection method separately.
   - `domainAndIntegrations` describes the origin, DNS, callbacks, mail sender,
     routing and configuration needed to restore service. The helper adds
     PostgreSQL and pgvector versions and schemas in `source.json`.
2. Create and verify an age identity on a separate recovery device. Keep its
   private key away from both hosts. Supply only its **public recipient** to
   the source. Set up a dedicated SSH alias for a separately administered
   host. Verify its host key independently and provision a private
   `~/feedbackland-backups` directory there. Bind a restricted account to
   that location. Supply credentials through the operator's SSH configuration.
3. Set `inventory_dir` and `recipient` in the operator shell. Use the
   `archive` path returned by the backup helper. Keep shell tracing off.

```sh
bundle=$(bash scripts/ops/pack-recovery.sh "$archive" "$inventory_dir" "$recipient") || exit 1
bash scripts/ops/copy-recovery.sh "$bundle" feedbackland-vault || exit 1
```

The packer checks permissions, excluded codes and the dump checksum. It
streams the archive and inventory through `age -r` into a dated encrypted
bundle. The copy script uses `scp`, verifies SHA-256 over SSH, then renames
the partial file. Save the printed checksum and path in a separate protected
record. A retry never overwrites an earlier destination. Investigate partial
transfers and send a newly packed bundle. Remove temporary plaintext using
the storage system's secure disposal procedure. Restrict access to all dumps.

Schedule a verified copy at least daily, allowing time for retries. Keep at
least 14 daily off-host points and any required historical copies. Preserve
the last verified copy on every failure. Alert on missed copies, failed
verification and failed drills in your own monitoring. Include the inventory
even if a managed platform provides a tested backup and export service.

**Recovery drill.** Start a timer before retrieval. Use a new isolated
workspace, verify the downloaded file against the independently saved
checksum and decrypt with the recovery identity. Set `bundle`, `identity`
and `expected_sha256` to the local file paths and saved digest.

```sh
set -eu
umask 077
archive=$(mktemp -d)
test "$(sha256sum < "$bundle" | cut -d' ' -f1)" = "$expected_sha256"
age -d -i "$identity" -o "$archive/recovery.tar" "$bundle"
tar -C "$archive" -xf "$archive/recovery.tar" feedbackland.dump sha256.txt source.json contents.txt inventory.json
(cd "$archive" && sha256sum -c sha256.txt)
```

Check the inventory against the source and restore into a **new empty
target** using the [private restore procedure](#backups-and-private-restore).
Keep all old writers and schedulers stopped and the target private.

- **Preserve credentials** by restoring the original injected secret before
  boot, replacing any value generated by a new platform. If the source used
  a database-generated secret, keep it in the restored database and omit
  the environment override. Restore OAuth and mail settings. Existing
  sessions and pending links may still work. For an incident, revoke them
  before exposure, following the rotation path below.
- **Rotate intentionally** only after independently checking the target
  host, database and board. Use the private target service and the actual
  database name and title. While all writers are stopped, run the following
  transaction once.

```sh
PGSERVICE=feedbackland-restore psql -X -v expected_database=feedbackland_restore \
  -v expected_board='My feedback board' -f scripts/ops/rotate-restored-auth.sql
```

Rotation revokes restored sessions, pending resets and popup handoffs,
search sessions and invites. The old Connect cookies become invalid.
Configure a new high-entropy auth secret consistently on all replicas.
Password hashes remain usable. Reconnect any stored AI key before enabling
AI. Check content counts, image hashes, login, restored key readability,
controlled OAuth callbacks and a password reset to a private mail fixture.
Block unwanted outbound traffic during the drill. Switch traffic and restart
scheduled backups only after these checks pass.

Record recovery-point age at the incident and elapsed time through validated
service recovery. For a test board up to 1 GiB the targets are a 24-hour
recovery point and a two-hour restore. Both depend on successful off-host
copies and measured restore drills. Measure your own installation before
relying on them.

### Upgrade bundled PostgreSQL 17 to 18

Rehearse on an isolated copy first. Use Compose v2.24.4 or newer. Preserve
the original PG17 files, volume name, app and database image digests, secrets
and environment. The example uses an existing PG17 project with the original
file saved as `compose.pg17.yml`, default database and role, a URL-safe
password and no custom `DATABASE_URL`. Place this checkout's `compose.yml`
and [overlay](deploy/postgres-major-upgrade.yml) beside it. Keep the original
project name. Pin the same app artifact for both. Keep public ingress closed.

```sh
set -eu
project=feedbackland-demo
old_board() { docker compose -p "$project" -f compose.pg17.yml "$@"; }
new_board() { docker compose -p "$project" -f compose.yml -f deploy/postgres-major-upgrade.yml "$@"; }
old_board stop app
```

Stop every other writer and the old scheduler, including replicas outside
this project. With PG17 still running, make a final verified dump using
the private service procedure and a PG17 or newer client. A private local
socket inside the PG17 container works when no port is published. Save the
final bundle and checksum off-host. Set `archive` to the verified directory.
Keep the source volume untouched. **Never mount it on the new major.**

```sh
old_board stop db
mkdir -m 700 backups-next
new_board --profile backup config --services
docker volume ls --format '{{.Name}}'
```

Expect only `app`, `db-next` and `backup-next` in the service list. Stop
if `${project}_feedbackland-db-next` already exists. Verify you are on the
intended Docker host. Start only the new database and check its version and
empty schema. The health check waits for TCP readiness.

```sh
new_board up -d --wait db-next
test "$(new_board exec -T db-next sh -c 'cat "$PGDATA/PG_VERSION"')" = 18
test "$(new_board exec -T db-next psql -XAt -U postgres -d feedbackland -c \
  "select count(*) from pg_tables where schemaname='public'")" = 0
(cd "$archive" && sha256sum -c sha256.txt)
new_board run --rm --no-deps -T --entrypoint pg_restore backup-next \
  -d feedbackland --no-owner --no-privileges --no-comments \
  --single-transaction --exit-on-error < "$archive/feedbackland.dump"
```

Verify the extension schema, counts and hashes before starting the same app
image privately. Route its original origin to this private instance during
the rehearsal. Reserve a free loopback port. Stop the one-off app after
the [credential checks](#encrypted-off-host-recovery).

```sh
probe=$(new_board run --rm -d --no-deps -p 127.0.0.1:38080:3000 app)
curl -f --retry 30 --retry-connrefused --retry-delay 3 http://127.0.0.1:38080/api/health
# Complete the private checks before stopping this probe.
docker stop "$probe"
```

At cutover, persist `COMPOSE_FILE=compose.yml:deploy/postgres-major-upgrade.yml`
in the private Linux project environment. Append your existing TLS overlay
if applicable. Confirm the effective services and ingress before opening
traffic. Always use this file set for future starts, backups and upgrades.

```sh
docker compose -p "$project" --profile backup up -d --wait app backup-next
docker compose -p "$project" logs backup-next
```

Use the **first** verified file from `backups-next` for a restore on a third
empty PG18 cluster. Set `first_dump` to the exact logged file path and use a
separate verified libpq service with PG18 tools.

```sh
pg_restore --dbname='service=feedbackland-proof' --no-owner --no-privileges \
  --no-comments --single-transaction --exit-on-error < "$first_dump"
```

Recheck the board, login and hashes there before accepting the upgrade.
Keep the old cluster stopped and the old volume intact for at least 14 days.

**Rollback before accepting writes.** Stop the new app, scheduler and
`db-next`. Restore the saved PG17 file set, image digests and private
environment. Start the original database, app and scheduler, verify the
board and reopen traffic. After new writes, switching back loses those
changes. Freeze traffic and use tested reconciliation or forward recovery.
Remove a specifically identified old volume only with separate confirmation
after retention. Never delete its data directory or remove all project volumes.

---

## AI configuration in this development milestone

Open **Admin → Settings → AI** after creating the board. **Connect OpenRouter** redirects on localhost and publicly indexed HTTPS boards. On a private board it opens OpenRouter separately and asks you to paste its one-time code. **Connect without listing** also uses this flow. You can paste a regular OpenRouter key directly. The board checks the key and model before enabling AI. **Confirm it’s yours** opens the key in your OpenRouter account, where you can set a dollar spend limit.

Connect suggests a $10 limit for a new key and requests a monthly reset. [OpenRouter lets you edit the amount](https://openrouter.ai/docs/guides/overview/auth/oauth#optional-parameters). Check the actual amount and reset period before authorizing. The board displays the provider's reported settings. If no limit appears, set one on OpenRouter. Connecting leaves existing keys unchanged.

**Skip for now** leaves the board available. **Not now** hides an Activity reminder for your account for 14 days. **Keep AI off** applies to every administrator while retaining the key. **Undo** can restore your previous key for five minutes if no newer settings change superseded yours. **Remove key** clears the stored copy. Revoke the original in OpenRouter to stop other uses.

If the account needs credit, you can add credit and close the tab. Visible settings pages check every 15 seconds. A single maintenance worker checks approximately every five minutes for up to seven days within the ordinary request allowance. After expiry, use **Test again**. Availability and budget changes appear in open board and admin tabs. The usage table reports missing prices separately. Estimates stay unavailable where tokenization, image billing, routing or observed usage cannot support a dollar amount.

Set `OPENROUTER_API_KEY` to screen new and edited feedback and comments, generate post titles and categories, and enable **Improve my draft**. Draft improvements send text only and preserve attached images. Without a key, posting and editing work, posts use the first sentence as their title, and the draft button is hidden.

The board and admin Activity feed support exact text search without an AI key. With a verified embedding model, a new search can also find related items. Later pages use the same database snapshot across replicas until the search ticket expires, ten minutes after issuance. A search holds at most 1,000 results, including exact matches on items still waiting for an embedding. If the ticket expires or the index generation changes, **Start a new search** keeps the query. Provider outages or an exhausted budget leave existing pages usable.

The only user content sent to OpenRouter during a search is the query. When the embedding finds borderline matches, the default relevance check can use one additional chat request to generate related terms. Feedbackland compares those terms with post and comment text locally. Reopening the same search or loading later pages reuses its results. Administrators can disable the check under **Admin → Settings → AI → Advanced settings and privacy**. Background indexing is a separate operation that sends indexable text to the embedding model.

Upgrading from the earlier search preview moves its saved preference into the new query-only setting and removes the old permission to send excerpts. Older replicas reading the migrated database cannot enable that permission again.

**Admin → System → Search index** shows the physical width, provider verification and indexing progress. Updating the model, even at the same width, requires an explicit rebuild. Review the affected rows and estimated batches before confirming. Rebuilds clear existing vectors, can briefly block writes and retire semantic search snapshots. When `AI_EMBEDDING_DIMENSIONS` is set it fixes the rebuild width. A single renewable maintenance worker indexes pending items under the shared daily allowance. Each successful provider batch saves its progress. Failed provider calls back off, and editing an item makes a previously skipped revision eligible again. A confirmed rebuild also repairs missing or mismatched cosine indexes on both posts and comments.

For new posts, the board asks for a title and category within the discretionary budget. Moderation evaluates the feedback and any eligible attachments and separately approves the proposed heading. If the heading is unavailable or unapproved, the board uses the first sentence of the feedback. A status change and its system-generated history entry are saved together.

A moderation refusal leaves the submission in the editor. A provider outage allows publication and records the reason. **Activity → Unscreened** lists the current revisions that lack full screening, including attachments that received text-only screening. **System → Moderation coverage** shows the current count and the number of distinct surviving items published without full screening in the last 24 hours. At the board’s full daily allowance, anonymous submissions receive HTTP 429 with `code: "DAILY_LIMIT"` and an ISO `resetsAt` at the next UTC midnight. The board displays that instant in the viewer’s timezone. Cross-origin clients can read the `Retry-After` header. Signed-in submissions can still be published with a coverage event. A busy screening worker asks the author to retry in five seconds.

| Environment setting | Default | Effect |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | Unset | Credential for requests to OpenRouter. Keep it in your server environment. |
| `OPENROUTER_MODEL` | `google/gemini-4-hydrogen` | Chat model ID. |
| `AI_SEARCH_MAX_DISTANCE` | `0.55` | Inclusive maximum cosine distance for semantic candidates, from 0 to 2. Smaller values narrow the results. |
| `OPENROUTER_EMBEDDING_MODEL` | `openai/text-embedding-3-small` | The small and large OpenAI text-embedding-3 models have tokenizer profiles. `none` disables embedding calls. |
| `OPENROUTER_PRIVACY` | `deny` | `deny` requests providers that decline data collection. `zdr` also requires zero data retention. `allow` permits collection. |
| `AI_TIMEOUT_MS` | `15000` | Request timeout in milliseconds, from 1,000 through 120,000. |
| `AI_DAILY_CALL_LIMIT` | `5000` | Ordinary model requests per UTC day, from 10 through 1,000,000. Moderation can use the full limit. Other calls share the first 80%. |
| `AI_EMBEDDING_DIMENSIONS` | `768` | Physical vector width selected at database creation. |

Use identical AI settings on every replica. To change environment overrides, stop all replicas, allow the previous configuration leases to expire (20 seconds), then restart with the new values. A replica that detects a configuration mismatch suspends AI requests. Environment settings override their stored fields. An explicit administrative off setting takes precedence over an environment key.

Embedding inputs preserve a Unicode prefix of up to 8,000 tokens, including continuous multilingual prose. Wide indexes use smaller request batches to stay within the provider response limit. An unset width uses the physical index width after a rebuild. Invalid OpenRouter settings suspend AI and produce a startup diagnostic while the board remains available.

Each attempted model request, including an allowed retry, consumes an allowance. An explicit administrator **Test again** may use up to 40 additional requests per UTC day across the instance. Usage records distinguish a reported zero price from a missing price. OpenRouter key spend limits control the monetary amount.

---

On upgrade, Feedbackland recognizes an old status comment when its exact stored markup and the post's current status come from the same original database transaction. An ordinary comment can contain identical markup. Rows whose history is ambiguous after later writes or a restore stay visible as discussion. Newly generated status changes carry an explicit event flag. Editing one into a discussion makes it visible in Activity.

## Background insight reports

Open **Admin → Insights** and choose **Generate insights**. You can leave the page and return, including through another replica. The board runs one analysis at a time and keeps the last successful report visible until its replacement is ready.

A run reads up to 2,000 of the newest open posts. It freezes up to 700 characters of plain text per post and up to 2 MiB for the snapshot. The report shows how many posts it read and omitted. OpenRouter receives the bounded post text, titles and categories. Feedback votes and comments contribute to the rankings locally.

Each batch holds up to 200 posts and 64,000 bytes of model input. A run with multiple batches needs one additional request to merge themes. Before the first call, the board reserves the entire plan within 80% of the shared daily AI allowance. An allowance too small for the plan is shown before any paid request. Usage counts the requests actually sent. Unused reservations expire at UTC midnight.

The report shows identified supporters and anonymous post counts separately. For ranking, each anonymous post contributes one demand signal. Participation scores use up to the newest 1,024 votes and 1,024 discussion comments per post. The score details identify limited samples, and reach is displayed as a lower bound when votes were sampled. A run combines matching titles across all batches and sends up to 200 candidate themes to the final merge. Up to 60 themes appear in the report. Opening a theme loads its underlying posts in pages.

If a provider request fails, the run ends. If the worker stops, the board marks the run failed after five minutes without a heartbeat. The previous report stays available, and an administrator can start a fresh run. Each fresh run needs its own reservation. If the full plan exceeds the daily share even on an unused day, increase `AI_DAILY_CALL_LIMIT` before restarting the analysis.

#### Revert background insights to P09

Stop every application replica and leave PostgreSQL running. From the P10 checkout, run the following once against the board database before starting P09. For an external database use the same file with `psql -v ON_ERROR_STOP=1 "$DATABASE_URL" -f scripts/ops/prepare-p09-insights-rollback.sql`.

```sh
docker compose stop app
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d feedbackland < scripts/ops/prepare-p09-insights-rollback.sql
```

The transaction fails interrupted work, clears temporary input and plans, and moves failed-run metadata to `insight_rollback_history`. P09 then reads the last successful summary, or shows its first-run state if there has been no success. Successful reports and daily usage remain available. The transaction can be run again after an interruption. Start the P09 application only after it commits.

---

## Authentication in this development milestone

A successful setup clears its code permanently. Changing or removing `SETUP_CODE`
after claim never reopens setup. Before claim, rotate it with another random
32-byte code and restart. Setup admits five attempts per client IP per 15 minutes
and refuses attempts if its limiter is unavailable. Keep startup logs private.

Set `APP_URL` to the board's exact public HTTPS origin for Secure cookies and
stable origin checks. Without it, the origin is inferred from forwarded request
headers and the cookie remains non-Secure; trusted ingress must overwrite those
headers. First-party sessions use HttpOnly, SameSite=Lax cookies. Drawer sessions
use a signed bearer in local storage, with memory fallback when storage is denied.
Explicitly embedded auth/tRPC requests ignore ambient cookies on the server too.
Signing out of the drawer leaves the first-party sign-in intact.

Administrative rights require a matching, unexpired first-party admin session
created within the last seven days; rolling expiry does not extend that age.
Sign out and sign in again on the standalone board when this window expires.
The same admin account in a drawer can manage only its own content.

Password sign-in allows ten failed attempts per normalized email per 15 minutes,
regardless of IP. An in-flight attempt reserves one of those ten slots before
password verification; successful and non-authentication-error attempts refund
their slots. Interrupted attempts conservatively occupy a slot until that window
expires. A targeted account lockout for that interval is possible.
Per-IP limits are best effort without a trusted ingress. Set `CLIENT_IP_HEADER`
for that ingress and `TRUSTED_PROXIES` to its IPs/CIDRs when it supplies a
multi-hop forwarded chain; both limiters use the same resolver.

Provider avatars remain remote URLs, so browsers contact that provider and a
backup does not contain the image bytes. Email accounts cannot set arbitrary
avatar URLs. Provider sign-in refreshes name/avatar; name-only edits preserve
the provider avatar. Provider access, refresh and ID tokens are not persisted.

### Social sign-in

Set a fixed HTTPS `APP_URL`, then configure a provider's credentials from
`.env.example`. Register the exact callback shown in **Admin > System**:
`APP_URL/api/auth/callback/google`, `/microsoft` or `/oidc`. A provider button
appears only when configured and available. OIDC requires an HTTPS issuer and
HTTPS endpoints in its discovery document. Generic OIDC discovery validates
issuer/JWKS metadata within ten seconds; failed discovery retries automatically
after a minute. **Retry discovery** on System advances a shared epoch so other
replicas converge within five seconds plus the bounded construction time. A
failed retry preserves the last working provider. Board pages, settings, Google,
Microsoft and password sign-in stay available during discovery.
The token endpoint uses `client_secret_basic` when discovery omits the method
or offers both Basic and POST. For a client registered for a particular method,
set `OIDC_TOKEN_ENDPOINT_AUTH_METHOD` to `client_secret_basic` or
`client_secret_post`. The issuer must advertise support for the selected method.

Each sign-in opens a confirmation page outside the widget. Allow that popup,
confirm the board and choose your account. Keep the widget open until it reports
success; polling also works when the provider severs the opener. Sign-out stays
on the board and does not sign you out of your identity provider. Account linking
is disabled: use the original method when an email is already registered.

### Password reset

For email delivery, set `APP_URL`, `SMTP_URL` (`smtp://` or `smtps://`) and
`SMTP_FROM`, then restart every replica. The System page reports whether mail is
enabled. Without mail, the reset dialog asks the user to contact an administrator.
An administrator can generate a one-time reset link for an existing non-admin
password account under **Admin > Admins**. This also works with an inferred app
origin. Give the link privately to that account owner. Administrators and
social-only accounts cannot receive an administrator-generated reset link.
At redemption, the issuer must still be an administrator and the recipient must
still be a non-admin password account. A successful reset revokes every session
and all outstanding reset links for the account. Changing the password while
signed in also invalidates outstanding reset links.

When upgrading an existing installation to this version, stop the previous
replicas before serving authentication traffic on the new version. The migration
expires previously issued reset links because those records did not identify
their issuer. Request new links after the upgrade.

### Recover administrator access

Temporarily configure `RECOVERY_CODE` as 32 random bytes in hex or canonical
padded base64, then restart all replicas. Keep it private. Visit `/recover`, enter
the code, an existing administrator's password-account email and a new password,
then review and confirm the displayed email. Recovery allows five attempts per
client IP per fifteen minutes and refuses attempts when its limiter is unavailable.

If no administrators remain, recovery can promote an existing password account.
It cannot create an account or convert a social-only identity. If necessary,
register a password account first. Recovery revokes the target account's sessions.
An interrupted attempt may already have changed the password; no administrator
access is reported until the final transaction commits. A live claim reserves
that account for fifteen minutes. Retry with the same code after the claim
expires. If its reset committed and the credential still matches, use the
password from that attempt. If another password change intervened, the retry
sets the newly submitted password before granting administrator access.
Successful recovery revokes outstanding reset links as well as sessions.

**After success, remove `RECOVERY_CODE` from every replica and restart them.**
The recovery route then returns HTTP 404. To perform a new recovery after an
already recovered account was subsequently demoted or changed its password,
rotate to a new random code.
Do not reuse setup codes, put recovery codes in URLs or retain reset links in logs.

## Troubleshooting

**The deploy failed, or the page won't load.**
Read the app and database logs for your Compose project with `docker compose -p feedbackland-demo logs`. Keep setup codes private.

**I've lost my setup code.**
If you haven't finished setup yet, change the `SETUP_CODE` setting in your
hosting dashboard to a new random 32-byte hex/base64 code and restart. If you _have_ finished setup,
you don't need it again — sign in with the email and password you chose.

**Port 3000 is already in use** _(Docker)_.
Something else on your machine is using it. Change the first number in
`compose.yml`, for example `"3001:3000"`, then open
[http://localhost:3001](http://localhost:3001) instead.

**The widget won't open on my website.**
Browsers refuse to embed an insecure page inside a secure one, so a board on
`http://localhost` can't be embedded on an `https://` site. Serve the board from its own HTTPS origin before embedding it on an HTTPS site.

**I want to use my own database.**
Remove the `db` service from `compose.yml` and point `DATABASE_URL` at your
own Postgres. Two things it needs:

- **The `pgvector` extension.** Available on RDS, Cloud SQL, Neon, Supabase and
  most managed Postgres. Without it the first startup stops and tells you so.
- **`?sslmode=require` on the end of the URL** if your provider requires an
  encrypted connection — most managed ones do.

---

## Operator references

- [Environment examples](.env.example)
- [Upgrade bundled PostgreSQL 17 to 18](#upgrade-bundled-postgresql-17-to-18)
- [Security and vulnerability reporting](SECURITY.md)
- [Testing and release checklist](CONTRIBUTING.md#release-checklist)
