# Hosted retirement record

The release owner designated `@feedbackland` as primary and `@DavidCnoops` as backup on December 1, 2026. P00 is in progress. [Primary owner](https://github.com/feedbackland) · [Backup owner](https://github.com/DavidCnoops) · [Release PR #10](https://github.com/feedbackland/feedbackland/pull/10)

## Before the first release merge to `main`

| Requirement | Dated evidence and outstanding work |
| --- | --- |
| Hosted Git deployments | On December 1 at 10:06 UTC the authorized operator disconnected `feedbackland/feedbackland` from Vercel project `feedbackland-org/feedbackland`. Vercel reported an empty Git link, the same ready production deployment of `be7fada3`, and the same verified wildcard domain. The preceding push of `cc03d757` had received a Vercel status at 08:51 UTC. Verification on a subsequent push is pending. [Previous GitHub commit status](https://api.github.com/repos/feedbackland/feedbackland/commits/cc03d757eacdfb89277ecd23d5de63be7a9ec39f/status) · [Production deployment record](https://api.github.com/repos/feedbackland/feedbackland/deployments/7121090104/statuses) |
| Hosted availability | At 10:01 and 10:06 UTC on December 1, HTTPS HEAD requests returned 308 at `feedbackland.com`, 200 at `api.feedbackland.com` and 200 at `demo.feedbackland.com`. Both observations used the same public routes. |
| npm account | On December 1 the registry listed `feedbackland-react@2.12.1` as latest. Its one public maintainer entry used the hosted domain. The account owner still needs to confirm a verified recovery email on a different domain and enforced two-factor authentication. Record the date and a private evidence reference here. [npm registry](https://registry.npmjs.org/feedbackland-react) |
| Domain continuity | On December 1 the .com registry reported expiration on November 13, 2027 at 13:47:35 UTC. The owners still need to confirm auto-renewal, current payment and backup contact details, who performs the annual renewal and parking check, and how responsibility passes to a successor. [Registry record](https://rdap.verisign.com/com/v1/domain/feedbackland.com) |
| Hosted signup freeze and notice | The owners still need to record the deployed freeze, actual notice date, precise UTC shutdown time, export deadline and delivery method. Allow at least 30 calendar days from actual notice to shutdown. Track export requests, decisions, delivery, retention and deletion in the private operator record. |
| Hosted credentials | Implementation and testing used isolated disposable checkouts and databases. The release owners still need to confirm transfer of the hosted credentials to operator-controlled storage and provide a private evidence reference. [Local isolation evidence](../../docs/superpowers/reviews/2026-10-18-p01-foundations-evidence.md#p00-boundary) |

## At retirement

P17 records the actual UTC parking switch, the legacy widget and API responses, 2.x package deprecation, completion of exports and hosted credential revocations. The owners retain responsibility for the domain, parking and billing after shutdown. Keep customer records, personal contact details and credentials private. [Retirement sequence](../../docs/superpowers/specs/2026-09-13-self-hosted-single-tenant-design.md#0--retiring-the-hosted-product)
