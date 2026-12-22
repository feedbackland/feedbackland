# Zeabur installation review

**Pending V17.** This draft has no verified public application digest.
Do not install or submit it until the [store release checks](../STORES.md)
permit the private walkthrough.

Create a private [template](https://zeabur.com/docs/en-US/template/template-format)
in a dedicated project and select a new HTTPS domain for the app. The
[service schema](https://github.com/zeabur/zeabur/blob/479ced09bd232a5f22b3c3c024c71eb8eae0a2e6/schema/prebuilt.json)
defaults TCP forwarding to enabled. Confirm the editor preserves
`portForwarding.enabled: false` on PostgreSQL **before deployment**.
Stop if the platform creates a public database endpoint. Confirm the
internal service hostname resolves, the database passes its TCP probe
and the app passes `/api/health`. Check project isolation and correct
expansion of the project-wide `BOARD_DATABASE_URL` before setup.
The platform password is for PostgreSQL. Read the separate
application-generated setup code in the private logs. Check for URL-reserved
characters in the database variable without recording its value. Stop if
another project or an untrusted service can see the database credential.

| Required observation | Outcome |
| --- | --- |
| Native import, image digests, storage and network | Pending |
| Private code retrieval and successful claim | Pending |
| Restart, login, post persistence and recovery | Pending |
| Reviewer, date, sanitized evidence and decision | Pending |
