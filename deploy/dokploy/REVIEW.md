# Dokploy installation review

**Pending V17.** This draft has no verified public application digest.
Do not install or submit it until the [store release checks](../STORES.md)
permit the private walkthrough.

Use the [blueprint format](https://github.com/Dokploy/templates#templatetoml-structure).
Import the metadata, logo, Compose and TOML files together. The board
domain routes to port 3000. Read `SETUP_CODE` from the generated environment
and verify the 32-byte base64 helper's padding. Confirm the separate database
value from the hex helper is URL-safe. The [runtime](https://github.com/Dokploy/dokploy/blob/b4e40abba7726bbc18fa03ab2dcd645bcd819951/packages/server/src/templates/index.ts#L53-L78)
uses `${hash:64}` for 64 hex digits. The [template validator](https://github.com/Dokploy/templates/blob/9e71cec2cc25d4144104d494992edcd5c63852b3/build-scripts/helpers.ts#L42-L46)
interprets the length as bytes instead. Test the dashboard value itself.
The [blueprint documentation](https://github.com/Dokploy/templates/blob/9e71cec2cc25d4144104d494992edcd5c63852b3/README.md#L149-L154)
discourages the older numeric JWT helper. Enable HTTPS and confirm the
public domain matches `APP_URL` before setup. Reject unresolved variables
and rerandomization of the database password on restart.

| Required observation | Outcome |
| --- | --- |
| Native import, image digests, storage and network | Pending |
| Private code retrieval and successful claim | Pending |
| Restart, login, post persistence and recovery | Pending |
| Reviewer, date, sanitized evidence and decision | Pending |
