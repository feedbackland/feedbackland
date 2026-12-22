# CapRover installation review

**Pending V17.** This draft has no verified public application digest.
Do not install or submit it until the [store release checks](../STORES.md)
permit the private walkthrough.

Use a private [version 5 One-Click template](https://caprover.com/docs/reference/one-click-schema).
Copy the generated setup value from the installation form before submitting.
The two hex generators must each return exactly 64 fresh characters.
Confirm HTTPS is enabled and enforced before claiming the board. The
database stays private behind Swarm DNS. Check the actual health endpoint
during startup and before routing traffic. Do not assume Compose
health checks or filesystem restrictions survive import.

| Required observation | Outcome |
| --- | --- |
| Native import, image digests, storage and network | Pending |
| Private code retrieval and successful claim | Pending |
| Restart, login, post persistence and recovery | Pending |
| Reviewer, date, sanitized evidence and decision | Pending |
