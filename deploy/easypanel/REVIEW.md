# Easypanel installation review

**Pending V17.** This draft has no verified public application digest.
Do not install or submit it until the [store release checks](../STORES.md)
permit the private walkthrough.

Copy `meta.yaml`, `index.ts` and `assets/logo.svg` together into
`templates/feedbackland/` in the
[templates project](https://github.com/easypanel-io/templates#defining-templates).
Build the catalogue, confirm the logo and test the playground output on
the panel. Confirm the runtime supports Web Crypto and resolves the private
database address using the selected project and service names.

The [domain mapping](https://github.com/easypanel-io/templates/blob/51c888849f05bb572a371b5285105ebef3391542/templates/formbricks/index.ts#L16-L47)
uses `$(EASYPANEL_DOMAIN)` for the initial route and `$(PRIMARY_DOMAIN)`
for `APP_URL`. Check the HTTPS origin and callback URLs with the generated
host and again after making a custom domain primary and redeploying.
Both services use exact image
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
