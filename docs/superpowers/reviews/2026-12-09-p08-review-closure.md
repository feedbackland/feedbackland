# P08 content AI review and closure

The review of PR #19 covered 62 files at `ce659f97` and recorded 18 findings.
Commit `8d1d27b0` addressed them and added production HTTP, database and browser
regressions. GitHub's phase 6a workflow passed on that commit. PR #19 merged into
`single-tenant-self-hosting` on November 30. The original local review document
has SHA-256 `75ee748300a963492db5aafd010ebe62b493c3630879b50b4c0674d0430e068c`.
[Reviewed PR](https://github.com/feedbackland/feedbackland/pull/19) · [Corrective commit](https://github.com/feedbackland/feedbackland/commit/8d1d27b037aa377f4cf7909f9c871e0441700aca) · [Passing workflow](https://github.com/feedbackland/feedbackland/actions/runs/43836373878)

| Finding | Reviewed behavior | Correction covered by regression tests |
| ---: | --- | --- |
| 1 | A refreshed editor could overwrite a newer saved edit. | The editor retains the revision on which editing began and reports a conflict when the saved content has changed. |
| 2 | Completing a submission erased text entered while the request was pending. | The board and drawer preserve edits made after submission. |
| 3 | Final authorization used a time sampled before a database wait. | Content writes recheck current authority before committing. |
| 4 | An individual moderation operation could exceed its deadline. | Preparation, provider work and retries share the operation's deadline. |
| 5 | A disconnected writer could leave database work waiting. | Waiting transactions observe cancellation and release their resources. |
| 6 | The memory and responsiveness check measured a different process from the server receiving requests. | The acceptance check sends real HTTP requests to the memory-limited production application and observes that server under load. |
| 7 | A daily-limit response omitted the reset instant. | The client receives the UTC reset instant and retry interval. |
| 8 | Cross-origin clients could not read the retry interval. | The public endpoint exposes the `Retry-After` response header. |
| 9 | Unusable generated titles and rewrites counted as successes. | Output validation determines error accounting and provider health. A rejected title uses the fallback. |
| 10 | Activity lost the reason for a sustained provider failure. | Moderation events retain the recorded credit, rate or authentication reason. |
| 11 | A board without a key reported an outage after an unrelated configuration error. | The keyless publication and rewrite paths preserve their expected availability and coverage behavior. |
| 12 | A configuration change misclassified a valid attachment. | A change during moderation produces the settings-change outcome. |
| 13 | Plain text skipped the specified retry after an input error. | The text-only path makes its one allowed retry and records the final outcome. |
| 14 | A status update could leave history and the displayed status behind. | The status and history commit atomically, and the client refreshes its displayed state. |
| 15 | Text the database could not store consumed model calls. | The write paths reject invalid text before contacting a provider. |
| 16 | Screened coverage could include a generated heading the moderator had never seen. | The moderation input includes the proposed heading. The application uses the fallback when the heading lacks approval. |
| 17 | A keyless board could retain a stale draft-improvement error. | The editor clears the obsolete error when that capability becomes unavailable. |
| 18 | Polling System scanned all content rows to count incomplete screening. | Partial indexes cover pending posts and comments. Query-plan tests check healthy and provider-outage distributions. |

The database and HTTP suite covers moderation, authorization, deadlines, retry accounting,
history and query plans. The editor suite covers stale revisions and drafts. The production
vision and keyless suites exercise the corresponding public entry points.
[Content regressions](../../../scripts/e2e/content-regressions.ts) · [Editor regressions](../../../scripts/e2e/content-editor-regressions.ts) · [Production vision checks](../../../scripts/e2e/content-vision-http.ts) · [Keyless HTTP checks](../../../scripts/e2e/keyless-content-http.mjs)
