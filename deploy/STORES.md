# Store packaging and verification

These are unlisted review files. No target has passed an installation. The
literal `PENDING_SIGNED_INDEX` prevents pulls throughout the candidate
series. For a stable version, the release owner must verify the matching
signed index and check in its release record. Never substitute
a different version, a local image ID or an architecture-specific child.

The [draft review](../docs/superpowers/reviews/2026-12-22-pr10-release-rehearsals.md#store-review)
records upstream validation and local application tests. Complete each
store's own walkthrough before recommending it.

From the repository root, after `npm ci`, run the following.

```sh
node --import tsx scripts/gen-wrappers.ts --write
node --import tsx scripts/gen-wrappers.ts --check
node --import tsx ci/check-wrappers.mjs
```

The generator reads the server version, Compose web and database services,
and, when available, the release workflow's `deploy/releases/<version>.json`.
It reconstructs the distribution index and checks both child identities.
Verify the published tag, OIDC signing identity, digest and provenance
independently before using a record. Review both platforms on the pgvector
index before refreshing the database pin. Keep the PG18 parent mount.
Regenerate one store with `--write <store>` for isolated review. CI rejects
missing, changed or extra output files. It parses YAML and TOML, renders
Compose with disposable secrets and exercises the Easypanel generator twice.

## Per-store acceptance

Use the store's native import flow with a fresh disposable database and the
approved stable version. Do not list or advertise the app before sign-off.

1. Record store version, date, reviewer, implementation commit, resolved app
   and database digests, hardware, price and evidence reference. Verify that
   private database credentials are unique to this installation, URL-safe
   and unmodified by interpolation. No public database ports.
2. Use the documented setup source. Confirm the dashboard hides credentials
   from visitors. Require 64 hex digits or canonical padded base64 representing
   32 random bytes. Never put this value in a report or capture. If generated
   privately by the app, restrict log access before first boot and confirm the
   host does not forward these logs elsewhere. Stop if the code is unavailable.
3. Claim the board at `/setup`. Remove injected setup values where the
   platform allows it. Umbrel supplies its app password again at boot.
   Verify that the board keeps the consumed code cleared. Restart both
   services and verify the code cannot be reused. Post, restart again, verify
   the post and sign in. Confirm HTTPS callbacks and widget access on a public
   installation. Stop all replicas before replacing an image. Demonstrate
   backup recovery and remove all test resources afterward.
4. Save dated outcomes, including failures and sanitized evidence links, in
   each store's review. Repeat after any template or release change. Submission
   needs a separate owner decision.

The stricter server credential contract supersedes illustrative short or
arbitrary-character passwords in the store table. The wrappers preserve that
contract. A store where the dashboard cannot provide a compatible private
code needs a different delivery mechanism before acceptance.
