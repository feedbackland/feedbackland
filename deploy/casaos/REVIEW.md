# CasaOS and ZimaOS installation review

**Pending V17.** This draft has no verified public application digest.
Do not install or submit it until the [store release checks](../STORES.md)
permit the private walkthrough.

Import the Compose file per the [CasaOS metadata specification](https://github.com/IceWhaleTech/CasaOS-AppStore/blob/main/docs/specs/compose-and-x-casaos.md).
Keep the catalogue ID `com.feedbackland.board` stable across upgrades.
The [source validator](https://github.com/IceWhaleTech/CasaOS-AppStore/blob/00d7a65411ac33e7105883c4b9fa78704527e8cf/.github/actions/validate-compose/scripts/validate_compose.py)
can render the file without credentials. With no password the app gets
an empty database URL and refuses to start.
Supply a unique password-manager-generated URL-safe PostgreSQL password in
the private project environment as `POSTGRES_PASSWORD` before import.
For example, use 64 random hex digits. Confirm both services receive
the same value. Use the app's private logs to retrieve the setup code.
Record how each store handles variable interpolation and the persistent
`/DATA/AppData/feedbackland/postgres` directory. Port 38214 is for a trusted
LAN. Require a public HTTPS tunnel and an explicit `APP_URL` for customer use.

| Required observation | Outcome |
| --- | --- |
| Native import, image digests, storage and network | Pending |
| Private code retrieval and successful claim | Pending |
| Restart, login, post persistence and recovery | Pending |
| Reviewer, date, sanitized evidence and decision | Pending |
