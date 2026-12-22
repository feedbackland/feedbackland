# Railway template for a single Feedbackland board

This is a template specification. There is no published template or verified
one-click install yet. The release owner must check pricing and approve a
disposable paid project before the P15 walkthrough. Build the private test
copy with `ghcr.io/feedbackland/feedbackland:1.0.0-rc.1` after that tag exists.
Confirm the [storage and backup limits](../TARGETS.md#railway) for the
selected workspace. Check the custom database volume's actual schedule.
Keep automatic image updates off on both services. Do not publish a template
using the stable `:1` reference until the stable release.

## Database service

Name it `postgres`. Use `pgvector/pgvector:pg18`, mount a persistent volume at
`/var/lib/postgresql` and keep TCP port 5432 private. Set these template values.

```dotenv
POSTGRES_DB=feedbackland
POSTGRES_PASSWORD=${{secret(32, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")}}
```

## Web service

Name it `feedbackland`. The stable image reference will be
`ghcr.io/feedbackland/feedbackland:1`. Generate an HTTPS domain, use the
platform port and set the health check to `/api/health`. Allow at least 1,020
seconds for an initial startup waiting on database readiness and migrations.

```dotenv
DATABASE_URL=postgres://postgres:${{postgres.POSTGRES_PASSWORD}}@${{postgres.RAILWAY_PRIVATE_DOMAIN}}:5432/feedbackland
APP_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
SETUP_CODE=${{secret(64, "abcdef0123456789")}}
BETTER_AUTH_SECRET=${{secret(64, "abcdef0123456789")}}
CLIENT_IP_HEADER=x-real-ip
RAILWAY_HEALTHCHECK_TIMEOUT_SEC=1050
```

Use separate generated values. Copy the setup code privately from Variables,
claim the board and remove the one-time value. Save the original auth secret
in a protected recovery inventory. Preserve it across restarts and restores.

## Acceptance and updates

Verify the deployed credentials, private database connection, pgvector,
health, public origin, client address header and spoofed header handling.
Record the actual cost, cold start, generated-code retrieval and a complete
board journey. Restart both services and check persistence. Test cutover under
traffic and confirm that all new requests see a single app artifact. Stop all
replicas before replacement if atomic cutover cannot be demonstrated. Take a
[recovery bundle](../../SELFHOSTING.md#backups-and-private-restore) first.
Record the tested image, UTC time and sanitized results without secrets.

See Railway’s [template functions](https://docs.railway.com/templates/create),
[variables](https://docs.railway.com/variables/reference) and
[template practices](https://docs.railway.com/templates/best-practices).
