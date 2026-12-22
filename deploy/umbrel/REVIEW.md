# Umbrel installation review

**Pending V17.** This draft has no verified public application digest.
Do not install or submit it until the [store release checks](../STORES.md)
permit the private walkthrough.

Use the [community-store layout](https://github.com/getumbrel/umbrel-community-app-store)
at the root of an isolated private test store. The app proxy routes port
38214 to port 3000 with proxy authentication disabled. Keep it on a trusted
LAN until claimed. Protect public use with an HTTPS tunnel, a fixed
`APP_URL` and an ingress that overwrites forwarding headers.

Require umbrelOS 2.1.1 or later. Before sharing the URL, open the private
app details in Umbrel and copy the default app password into the setup
form. Choose a separate admin password. Keep the Umbrel value private
even after setup. A fresh database on the same Umbrel installation can
receive the same value again.

The [2.1.1 runtime](https://github.com/getumbrel/umbrel/blob/c5b9bffdeccebb0bdce6d3bf13310aa55738e585/packages/umbreld/source/modules/apps/legacy-compat/app-script#L282-L298)
provides separate `APP_SEED` and `APP_PASSWORD` values. Only the former
supplies the database password. The latter matches the 64 hexadecimal
characters in the [private details panel](https://github.com/getumbrel/umbrel/blob/c5b9bffdeccebb0bdce6d3bf13310aa55738e585/packages/umbreld/source/modules/apps/routes.ts#L210-L220)
through [Umbrel's app-specific derivation](https://github.com/getumbrel/umbrel/blob/c5b9bffdeccebb0bdce6d3bf13310aa55738e585/packages/umbreld/source/modules/apps/app.ts#L1278-L1284).
Confirm dashboard access and a claim without opening logs. Verify that
the consumed code stays cleared after a restart with the same environment.
Check the `data/postgres` directory under the app data root through a
host update and a storage move. Back up before reinstalling.

On December 22, 2026 the generated manifest and store metadata passed the
[2.1.1 upstream schemas](https://github.com/getumbrel/umbrel/blob/c5b9bffdeccebb0bdce6d3bf13310aa55738e585/packages/umbreld/source/modules/apps/schema.ts#L89-L139).
The version check accepted 2.1.1 and rejected 2.1.0. A native walkthrough
on the stable server remains required.

| Required observation | Outcome |
| --- | --- |
| Native import, image digests, storage and network | Pending |
| Private code retrieval and successful claim | Pending |
| Restart, login, post persistence and recovery | Pending |
| Reviewer, date, sanitized evidence and decision | Pending |
