# Umbrel installation review

**Pending V17.** This draft has no verified public application digest.
Do not install or submit it until the [store release checks](../STORES.md)
permit the private walkthrough.

Use the [community-store layout](https://github.com/getumbrel/umbrel-community-app-store)
at the root of an isolated private test store. The app proxy routes port
38214 to port 3000 with proxy authentication disabled. Keep it on a trusted
LAN until claimed. Protect public use with an HTTPS tunnel, a fixed
`APP_URL` and an ingress that overwrites forwarding headers.

Use the app-scoped seed for PostgreSQL and the application's separate random
setup code from the private app log view. The documented `APP_PASSWORD`
contract does not guarantee a 32-byte hex or canonical base64 code. The
planned password-panel path remains unresolved. Do not enable distribution
until secure dashboard retrieval is confirmed and the deviation is approved.
Confirm the app data directory survives an update and reinstall.

| Required observation | Outcome |
| --- | --- |
| Native import, image digests, storage and network | Pending |
| Private code retrieval and successful claim | Pending |
| Restart, login, post persistence and recovery | Pending |
| Reviewer, date, sanitized evidence and decision | Pending |
