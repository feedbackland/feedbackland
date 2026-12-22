# Dokploy installation review

**Pending V17.** This draft has no verified public application digest.
Do not install or submit it until the [store release checks](../STORES.md)
permit the private walkthrough.

Use the [blueprint format](https://github.com/Dokploy/templates#templatetoml-structure).
Import the metadata, logo, Compose and TOML files together. The board
domain routes to port 3000. Read `SETUP_CODE` from the generated environment
and verify the 32-byte base64 helper's padding. Confirm the separate database
value from the hex helper is URL-safe. Reject unresolved variables and
rerandomization of the database password on restart.

| Required observation | Outcome |
| --- | --- |
| Native import, image digests, storage and network | Pending |
| Private code retrieval and successful claim | Pending |
| Restart, login, post persistence and recovery | Pending |
| Reviewer, date, sanitized evidence and decision | Pending |
