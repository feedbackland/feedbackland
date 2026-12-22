# Security policy

## Report a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/feedbackland/feedbackland/security/advisories/new)
to submit a private advisory to the maintainers. If that option is unavailable,
ask a maintainer for a private channel without disclosing the issue publicly.
Include the affected version or commit, impact and a minimal reproduction
using disposable data. Omit credentials, recovery bundles and private logs.

## Supported versions

Once a stable self-hosted server is released, security fixes target the
latest minor version of the current major. Use the newest patch of that
minor. This development candidate is still undergoing acceptance.

## Operating a board

- Backups contain credentials and user data. With a database-generated auth
  secret, the database also contains the secret needed to decrypt stored AI
  credentials. Protect dumps, external copies and recovery keys accordingly.
  Follow the [restore and rotation procedure](SELFHOSTING.md#backups-and-private-restore).
- Expose the board through HTTPS and allow requests only through the trusted
  ingress. Set the client address header and proxy ranges for that ingress.
  Per-IP limits are best effort when a client can supply the header directly.
- A drawer bearer token is script-readable. Keep third-party scripts out of
  the board origin. Use the standalone board for administration.
- Limit access to the first startup log and platform variables. Remove
  `SETUP_CODE` after claim. Remove `RECOVERY_CODE` from **every** replica and
  restart them after [administrator recovery](SELFHOSTING.md#recover-administrator-access).
