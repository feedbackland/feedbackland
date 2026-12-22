# Easypanel installation review

**Pending V17.** This draft has no verified public application digest.
Do not install or submit it until the [store release checks](../STORES.md)
permit the private walkthrough.

Load the metadata and TypeScript generator into the
[templates project](https://github.com/easypanel-io/templates).
Confirm the runtime supports Web Crypto and substitutes the project and
domain variables in the app environment. Both services use exact image
references to ensure the database includes pgvector. Verify the database
has a volume and no domains. Retrieve the independently generated 64-digit
hex setup code from the app environment. Verify passwords are generated
only at template creation and preserved across redeployments.

| Required observation | Outcome |
| --- | --- |
| Native import, image digests, storage and network | Pending |
| Private code retrieval and successful claim | Pending |
| Restart, login, post persistence and recovery | Pending |
| Reviewer, date, sanitized evidence and decision | Pending |
