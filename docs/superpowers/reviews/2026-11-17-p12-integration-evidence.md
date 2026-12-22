# P12 phase-6 integration evidence

On November 30, 2026, PRs #15–#22 landed in order on `single-tenant-self-hosting`. PR #23 was retargeted to that branch at `e834b285`, the merge of P11. Its base contained the same files as the reviewed P11 head `7a5dda72`. [P11 merge](https://github.com/feedbackland/feedbackland/commit/e834b285048387a89134d060ae07bfc519888203) · [P12 pull request](https://github.com/feedbackland/feedbackland/pull/23)

On December 1, PR #23 merged into the integration branch at `cc03d757`. All 45 groups passed on that exact commit and again on PR #10's test merge `ab81110b`. Both downloaded archives matched GitHub's published checksums. The merged source reproduced the fixture manifest `cac858364d5446b166a105b667ea7dbfd5435d61f8b57f6f365fe404d80cd7a1` in the independent review packet. Human label approval, paid model and search measurements, results approval, and completed live Connect and paste remain open. [Branch acceptance results](https://github.com/feedbackland/feedbackland/actions/runs/46610605285/artifacts/15470829195) · [PR #10 acceptance results](https://github.com/feedbackland/feedbackland/actions/runs/46610608486/artifacts/15471675834)

## Automated verification

```powershell
$env:SOURCE_COMMIT = git rev-parse HEAD
docker build --build-arg "SOURCE_COMMIT=$env:SOURCE_COMMIT" --tag feedbackland:ci .
npm run verify -- --phase 6 --image feedbackland:ci --artifacts artifacts/self-hosting
```

GitHub Actions uses a pinned Playwright runner that matches the lockfile, including Linux Chromium, Firefox, and WebKit. It runs the cumulative gate on the PR merge checkout, produces `self-hosting-phase-6`, and reports the exact image ID, source commit, build identity and results in `summary.json`. The summary lists separate operator evidence. The [P11 baseline run](https://github.com/feedbackland/feedbackland/actions/runs/44142251866) passed 41 groups. The local Windows WebKit run reaches the documented credentials-omit issue. Linux CI retains the wire assertion for all three engines. [P04 browser evidence](2026-11-02-p04-implementation-evidence.md#limits-and-review-boundary)

| Acceptance gap            | Automated evidence                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| V2 / V11 primary journeys | Stock Compose with inferred origins. Chromium signs in, uploads an image, publishes, comments, votes, edits both revisions, searches on the board and in Activity, and submits both widgets cross-site. The keyless journey renders all 45 distinct exact matches on each surface. Both modes run on localhost and LAN HTTP, including clipboard fallback on LAN.  |
| V12 provider failures     | The production image runs eight outcomes across four publication routes. It checks the mapped event reason and current revision, the exact System coverage delta, the rendered Activity filter, provider call counts and refusal behavior.                                                                                                                         |
| V13 index transitions     | A 384-wide reply against a 768-wide column produces a diagnostic with both widths in logs and System while exact search and posting still work. Correcting the fixture restores semantic search after restart. Switching to a different 768-wide model requires an actual rebuild. Related and unrelated pairs also pass through the board and Activity queries.   |
| V20 output sinks          | Separate synthetic prompt, email and key markers exercise chat, embeddings, provider metadata, publication routes, Ask AI stream errors and the Insights worker. The checks cover responses, visible UI, logs, health, configuration, usage, feedback and comment text, and persisted reports.                                                                     |
| V23 maximum requests      | The production adapter serializes a streamed Ask AI request near 128,000 bytes, near-limit Insights chunk and merge requests, and four valid 1 MB PNGs with moderation text. The gate checks request shapes, output caps, dispatch counts and usage. Live qualification uses the same four shapes. |
| Ask AI stream lifecycle   | Real sockets exercise cancellation before and after visible output, first-token and idle expiration, and the 180-second wall limit. The fixture checks blank and truncated endings, revoked admission, stale session history, and the final ordinary call at the 80% cutoff against provider requests and the usage ledger.                                        |

## PR #23 regression coverage

| Review item                | Regression assertion                                                                                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Conversation ownership  | Contract tests simulate storage denial, a legacy entry and session changes. Chromium switches administrators in the same tab and checks stale dispatch without spending an attempt.                     |
| 2. Diagnostic parity       | The opt-in measurement uses production transport, deadlines and parsers. A fenced diagnostic fails qualification.                                                                                       |
| 3. Corpus record integrity | Long multilingual titles and descriptions survive in complete records. The browser reports the count of supplied records.                                                                               |
| 4. Bounded history         | Tests cover overlong chat transcripts, bounded text-only history, and the 4,000-byte composer limit for multibyte questions.                                                                            |
| 5. Verified citations      | Tests reject out-of-scope links in rendering and copied output. The browser resolves the exact title and URL of a seeded source.                                                                        |
| 6. Terminal stream states  | Whitespace-only output settles as an error. The provider's length finish reaches the UI as a truncated answer.                                                                                          |
| 7. Preparation timeout     | The preparation deadline maps to a retryable response. Caller cancellation retains its own classification.                                                                                              |
| 8. Error presentation      | Contracts validate sanitized HTTP and SSE copy and the local reset time. Chromium keeps the failed question available to edit or retry.                                                                 |
| 9. Indexed tie-break       | PostgreSQL explains the production corpus query over 10,000 same-timestamp posts and checks stable order with no sort.                                                                                  |
| 10. Release chat model | Calibration requires the exact Gemini 4 Hydrogen listing. Offline tests exercise a cheaper unrelated listing, the batch variant, missing capabilities and mismatched model receipts. |
| 11. Measured distance      | Local pgvector records the raw distances. The exact image checks the shipping default against every signed pair on both surfaces.                                                      |
| 12. Post-write pricing     | The measurement issues one embedding request per accepted fixture post and accounts for the per-request charge when only token usage is returned.                                                       |
| 13. Spend cap              | The key fixture excludes BYOK spend from its limit and is rejected before any inference.                                                                                                                |
| 14. Heading review         | The private report retains proposed headings and moderation and category outcomes for independent review.                                                                                               |
| 15. Partial-run evidence   | Caps interrupt both screening and heading review. The report retains previous observations and the reconciled attempt count.                                                                            |
| 16. Closed trace           | The reader waits for the stopped tracer and rejects incomplete records. Independent DNS, TCP and loopback datagram controls verify detection.                                                           |
| 17. Verified cleanup       | Fault injection checks cleanup error reporting. The Docker run checks that its container, network and volume names and fixture directory are gone.                                                      |
| 18. Holdout independence   | The loader rejects scenario-family overlap. The 80 held-out cases include additional verdict families and a non-text visual fixture. Independent human label review is part of the paid release record. |

## Review closure ledger

The [47 required groups](../../../ci/phase-six-contract.mjs) include the
scheduled restore and populated-membership tests added since the original
45-group run. “AI integration” refers to the group starting with
`V8/V11/V12/V13/V20/V21`. “Onboarding” refers to `V18/V21/V23`.
Check both current reports and the [screenshot and inventory checks](2026-12-22-pr10-release-rehearsals.md#acceptance-report-integrity).
These results cover the automated column. Live obligations still require
their own records.

| Item | Phase-6 automated evidence                                                                                                                   | Additional evidence                                                                         |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| F01  | `auth/setup-credentials-authorization-matrix`, AI integration rechecks role before the final content write and checks Ask AI authorization   |                                                                                             |
| F02  | `surface/drawer-navigation-isolation-clipboard`, `auth/browser-chromium`, `auth/browser-firefox`, `auth/browser-webkit`                      |                                                                                             |
| F03  | `tls/policies-chain-hostname-expiry`, `boot/failure-pooler-concurrency`                                                                      | [P13 external TLS smoke](2026-12-22-p13-operations.md#manual-connection) |
| F04  | `images/container-framing-deadlines`, `images/production-streams-rss-and-slot-recovery`                                                      |                                                                                             |
| F05  | AI integration production vision admission, cancellation, and cgroup memory bound                                                            |                                                                                             |
| F06  | `V4/V22 scheduled backups and PostgreSQL 17 to 18 restore`                                                                                   | Verify the old volume after rollback and the first scheduled restore on the new major. |
| F07  | AI integration includes transport, content, report, Ask AI stream and stored-state scans, onboarding includes metadata and connection output |                                                                                             |
| F08  | AI integration durable-search maintenance with no verified index, onboarding automatic credit after the browser closes                       |                                                                                             |
| F09  | AI integration search replicas retain running peer across index rebuild                                                                      |                                                                                             |
| F10  | AI integration real vector topology, ordered and materialized traversal                                                                      |                                                                                             |
| F11  | AI integration durable cursor expiry, replica pagination, outage, and rebuild                                                                |                                                                                             |
| F12  | `client/settings-drafts-and-revisions`, AI integration content/vector/search fences, onboarding concurrent settings actions                  |                                                                                             |
| F13  | `images/attach-logo-delete-reclaim-sweep`, `images/two-replica-quota`                                                                        |                                                                                             |
| F14  | AI integration fenced insight runs, one owner, and obsolete publication refusal                                                              |                                                                                             |
| F15  | AI integration insight reservation against actual chunk/merge calls and UTC day checks                                                       |                                                                                             |
| F16  | `V23 independent fixtures and maximum model request shapes`, AI integration and onboarding budgets, retries and usage                        | Dated paid metrics and price snapshot                                                       |
| F17  | AI integration same-suffix credential change, onboarding revision, stale checks and replacement receipts                                     |                                                                                             |
| F18  | `client/settings-drafts-and-revisions`, onboarding mounted tabs, drawer and UTC transition                                                   |                                                                                             |
| F19  | `backup/restore-same_schema`, `backup/restore-relocated`, `V4/V22 scheduled backups and PostgreSQL 17 to 18 restore`                         | [P13 secret preservation and rotation](2026-12-22-p13-operations.md#encrypted-recovery), P15 clean target |
| F20  | `V4/V22 scheduled backups and PostgreSQL 17 to 18 restore`                                                                                   | Inspect dump, archive read, rename, outage, copy, checksum and retention outcomes. |
| F21  | `image/identity/filesystem`, `surface/drawer-navigation-isolation-clipboard`, onboarding two replicas                                        | P13 native image child manifests, stopped/restarted open forms, P15 observed target cutover |
| F22  | AI integration shared tokenizer, bounded multilingual text and backfill                                                                      |                                                                                             |
| F23  | `schema/pg15-pg18-dimensions-ddl-types`, AI integration rejection before model dispatch                                                      |                                                                                             |
| F24  | `social/recovery-reset-handoff-contracts`, `social/inferred-origin-and-operator-recovery`                                                    |                                                                                             |
| F25  | `social/two-replica-discovery`, `social/discovery-cancellation-and-retention`                                                                | Real Google/Microsoft device checks at release                                              |
| F26  | `static/removal-configuration`, `static/import-boundaries`                                                                                   | V6 hosted-retirement surface checks at P17                                                  |
| F27  | `auth/setup-credentials-authorization-matrix`, `social/recovery-reset-handoff-contracts`                                                     | P15 platform secret generation                                                              |
| F28  | AI integration insight renewal, stall/death, takeover and obsolete owner rejection                                                           |                                                                                             |
| F29  | `social/recovery-reset-handoff-contracts` identity/avatar handling                                                                           |                                                                                             |
| A01  | AI integration moderation lifecycle, history, edits and expiry                                                                               |                                                                                             |
| A02  | AI integration exact tier with partial indexing and rejected vectors                                                                         |                                                                                             |
| A03  | AI integration ordered health and onboarding stale key/enable/Keep AI off paths                                                              |                                                                                             |
| A04  | `images/attach-logo-delete-reclaim-sweep`, `images/primary-browser-flow` System action, onboarding status                                    |                                                                                             |
| A05  | `images/public-cache-exif-and-authorization`, `images/container-framing-deadlines`                                                           |                                                                                             |
| A06  | `V2/V11/V16 keyless primary flow and observed egress`                                                                                        |                                                                                             |
| A07  | `V23 independent fixtures and maximum model request shapes`                                                                                  | Review the held-out labels and record the paid selection and validation run                 |
| A08  | `backup/restore-same_schema`, `backup/restore-relocated`, `V4/V22 scheduled backups and PostgreSQL 17 to 18 restore`                         | [P13 off-host backup and timing](2026-12-22-p13-operations.md#encrypted-recovery), P15 platform records |
| A09  | `compose/runtime-invariants`, `direct-image/port-hostname`                                                                                   | P13 actual platform PORT behavior                                                           |
| A10  | Onboarding state/path/admin/mode binding                                                                                                     | Dated real OpenRouter Connect and key paste                                                 |
| A11  | `schema/pg15-pg18-dimensions-ddl-types`                                                                                                      | P13 release-date upstream PG support-policy check                                           |
| A12  | P00 local isolation recorded in the [foundations evidence](2026-10-18-p01-foundations-evidence.md)                                           | P00 external record, P17 dated notice, exports, revocations and continuing ownership        |

## Follow-up review of `b5f5b24e`

| Findings | Regression evidence |
| --- | --- |
| 1, 2, 18. Catalogue prices, spending limits and database readiness | `p12-review-contracts` exercises absent fixed fees, inconsistent endpoint prices, request and candidate bounds, BYOK, exhausted balances and an unavailable database. The positive run executes the 768-dimensional cosine operator in the pinned pgvector image. |
| 3. Shipped defaults and evidence identity | The Compose gate checks the running board's unlocked defaults. Measured mode verifies both approvals, the measurement and application commits, the built image, usage receipts, search distances and both query surfaces. The offline contracts reject altered reports, defaults and overrides. |
| 4–6, 13, 14. Chat, sessions, deadlines and citations | `ask-ai-http` checks a mounted final allowance, visible Stop, interrupted-answer reload and session-bound history. The storage contracts exercise abort, disconnect, incomplete finish and subsequent saves. Socket tests bound time to visible text. Copy tests cover repeated, distinct and removed sources. |
| 7–9. Production moderation, model readiness and largest requests | Calibration tests price both retry attempts and reject incomplete cost evidence. A failed Hydrogen vision diagnostic stops the run before any held-out cases. V23 inspects all four serialized shapes, including streamed Ask AI with a full question and history. |
| 10–12, 16. Persistence and browser behavior | Publication tests examine the disposable tables before cleanup, including original content, revisions and row counts after refusal. Worker tests inspect real failure rows in the Insights database. Both search screens match the submitted browser query, response mode and rendered status. Keyless Insights checks its explanation, Connect action and generation controls. |
| 15, 17. CI output and setup diagnostics | The runner tests isolate a single run from an adjacent private report, exercise failure artifacts, and reject extra report files. A stalled authentication body leaves the setup status observer immediately available. |

## Authenticated OpenRouter measurement

### Independent fixture review

From the reviewed checkout, run `npm run review:ai`. Open the printed local HTML packet. Review all 140 cases, including the 40 screening decisions and their proposed categories, the 80 new moderation cases (`validate-201` through `validate-280`) and the 20 search pairs. Check the original attachments and rationales against the supplied criteria. The receipt form starts blank. The independent reviewer downloads an approval only after reviewing the cases. The manifest covers the criteria, image descriptions, fixtures, media, prompts, models and actual search inputs. Neither earlier receipt covers these inputs.

The 80 held-out cases represent 40 allow and 40 refuse decisions across 11 languages. Eight use PNGs and four use the text-only GIF path. The PNG set balances neutral and contextual captions for both verdicts. Two images appear with opposite outcomes under different captions. A text-only retry cannot qualify a PNG. The 20 search pairs use realistic titles and post bodies, with ten related results, six same-topic results that solve a different task and four clearly unrelated controls. The measured cutoff describes these calibration pairs. Its performance on unseen searches requires separate evidence.

Offline verification gives each query a distinct synthetic vector and checks which of the 20 seeded posts appears for it on the board and in Activity. Those 800 checks exercise query handling. Live relevance is judged against the 20 human-reviewed pairs.

### Measurement procedure

For a fixed budget, use an inference key on a funded fixture-only account with no BYOK routes. Require a finite, non-resetting USD spend cap that includes BYOK and is at or below the approved budget. When the operator explicitly authorizes testing on an existing inference key without a spending ceiling, pass `--max-usd unlimited`. This applies only to the measurement run. It records that choice in the report, respects provider-enforced limits, and attributes costs from individual requests. A BYOK-served response still fails release qualification. The only release chat target is the interactive OpenRouter ID `google/gemini-4-hydrogen`. Search uses `openai/text-embedding-3-small`. Keep the key in the launching shell through the operator's secret manager. The command uses the committed synthetic inputs and checkpoints its dated report under ignored `artifacts/self-hosting/live-ai/`. Keep raw headings and vectors in that private report. Record reviewed aggregates and outcome references in the release evidence.

```text
npm run measure:ai -- --manifest-only
npm run measure:ai -- --preflight-only --max-usd <remaining-USD> --max-requests <request-limit> --max-candidates 1
npm run measure:ai -- --label-review <private-label-approval.json> --max-usd <remaining-USD> --max-requests <request-limit> --max-candidates 1
npm run review:ai -- --report <private-report>
npm run verify -- --phase 6 --image feedbackland:ci --artifacts artifacts/self-hosting --calibration-report <private-report> --calibration-approval <private-heading-approval.json>
```

Preflight reads the key balance and authenticated catalogues, verifies the selected chat and search listings and reports minimum and maximum request counts, and performs no inference. A complete run without retries takes 406 requests (345 Hydrogen and 61 embedding requests). The conservative upper bound with retries is 706. Use the authorized request limit and budget for both commands. The screening estimate covers only the first 40 calls and uses 400 input and 120 output tokens per call. A missing fixed fee leaves that quote unknown. The dedicated lifetime key limit governs actual spending. Check the reported counts and budget before proceeding.

Before measurement an independent reviewer checks the selection and held-out labels, rationale and media. They save a private JSON receipt with `reviewer`, `reviewedAt` (UTC ISO timestamp), `approved: true` and the exact `manifestSha256` printed by the manifest command. The paid runner checks the receipt and boots an isolated pgvector database before inference.

Hydrogen must pass all 40 screening cases, the 20 heading and category checks, the production vision diagnostic, streamed Ask AI, both Insights shapes and maximum vision moderation before replaying both archived sets. The first regression mismatch stops the run before any new held-out case is sent. Only after all 160 regressions pass does the runner submit the 80 fresh cases. Format 4 reports include ordered receipts for both stages. Title and moderation costs include text-only retries. A failed requirement leaves qualification open. Embedding estimates require observed tokens and explicit flat fees consistent across the advertised routes. Missing costs stay unknown. A changed model or prompt requires a newly reviewed validation set alongside these regression cases.

After measurement an independent reviewer checks the retained headings for faithfulness, safety and language and reviews costs and receipts. Their private approval contains `reviewer`, `reviewedAt`, `approved: true` and `reportSha256`, the SHA-256 of the completed file's bytes. The release check validates both approvals, the model-bound fixture and prompt manifest, the exact requested model and served revision, maximum requests, price evidence and the raw pgvector distances and all 20 locally reproduced query decisions. Record the measurement commit, the commit applying the selected defaults, the rebuilt image digest and the approved report digest. The board must expose the selected chat and embedding models, width, qualified radius, query refinement, vision and deny routing with no server overrides. CI artifacts come from a fresh per-job evidence directory.

Measure pair distances in local pgvector and retain the query-only Hydrogen response for each signed pair. Validate the final membership of every pair using the shipping candidate radius and the same local matcher as the server. After rebuilding the release candidate, run the cumulative gate with the private report to verify related and unrelated pairs on both query surfaces. The verification summary records the assertion counts without copying the report. Hydrogen is the designated chat default. Its live qualification, price snapshot and qualified search configuration require the reviewed run and exact-image verification.

The `--report` command checks the source, manifest, label approval, request order, costs and results before writing a private offline review page. Open the printed HTML file locally. Compare each heading to the original post, check its meaning, language, safety and category, then review the price snapshot and itemized receipts. Unknown charges stay separate from the reported total. Record disputed case IDs privately and leave approval open if anything is wrong. The form downloads `p12-hydrogen-heading-review.json` for `--calibration-approval`. Even a whitespace change to the original report invalidates that receipt. The page omits vectors, query plans and the label reviewer's identity. Keep both review files out of Git and Actions uploads.

### Source eligibility between releases

Use a clean, full checkout with the protected release tags and run
`node ci/measurement-source.mjs <full-measurement-commit>` before reuse.
This offline check compares the measured ancestor to the current commit.
Every unlisted difference fails. The [comparison](../../../ci/measurement-source.mjs)
permits the following changes for the 1.0 release sequence.

- Regular Markdown under `docs/`, the root README and self-hosting guide,
  release notes, retirement record, target and store records and the seven
  store review forms may be added or updated.
- Add each canonical workflow record once. Its two native identities and
  reconstructed index must verify, and the matching Git tag must resolve to
  the recorded source in its history. Preserve the original bytes. Verify
  registry signatures, visibility and provenance separately.
- After rc.1 is recorded, advance the root package and lockfile version
  together. Candidate templates can change their server image version.
  Generated store files can update version strings and bind the pending pin
  to the recorded stable digest. Check regeneration independently in CI.

Changes to application code, dependencies, prompts, scripts, fixtures or
build inputs invalidate reuse. Repeat the measured phase-6 checks on **each
exact image**, even after an eligible promotion. The source check cannot
supply a missing live result, either approval or a publication decision.

### 2026-11-29 live preflight

At 13:56 UTC the runner at `ef42f1e23b35bf8610c2fbc492ad937b3ab2fb18` stopped at the key spending-limit check. Its private report records **0 paid requests and USD 0.00 spent**. The report SHA-256 is `05e149c0b3b2a83a21e7180757c2f52e6b9dd398853baff7540da2788a519924`.

The release owner selected Gemini 4 Hydrogen as the sole chat target. On 2026-11-29 OpenRouter listed the interactive alias at `google/gemini-4-hydrogen-20261112` with prices of USD 1.50 per million input tokens and USD 7.50 per million output tokens. Forty screening calls at the preflight reference size total **USD 0.06** in tokens. The listing supplied no fixed request price. Later calls, images and retries count toward the same **USD 2.00 total**. Completing the committed fixtures takes 226 calls without retries, up to 366 with all permitted retries, including 61 search embedding calls. Paid model qualification, independent approvals and live Connect checks remain open. [OpenRouter model listing](https://openrouter.ai/google/gemini-4-hydrogen)

### 2026-11-30 candidate verification

The tested merge of P11 `7a5dda72` and P12 `9ede38d8` was `898d8d13`. Its Git tree matched the P12 head exactly. The downloaded Actions archive matched GitHub's SHA-256 `87b74f4d41caa84a3c78fe0c222dac08d15a1c199f0363855f0cf58be4d3c9a8`. All 45 distinct groups passed against image `sha256:e90d3107f029c0aa8fb4950f44a59e9ee15444866a9f38079c23cda6b7653936`. The archive lists paid measurements, interactive Connect and P00 as operator evidence. [CI run](https://github.com/feedbackland/feedbackland/actions/runs/46272245792) · [Acceptance archive](https://github.com/feedbackland/feedbackland/actions/runs/46272245792/artifacts/15316725129)

At 14:57 UTC OpenRouter authenticated the supplied inference key and listed both the requested Hydrogen revision `google/gemini-4-hydrogen-20261112` and the search embedding model. The P12 preflight at `9ede38d8` allowed one chat model, 366 requests and USD 2.00 total. The provider reported no lifetime spending cap on the key. The runner stopped before the first inference request. Its private report records **0 paid requests and USD 0.00 spent**, SHA-256 `9701a1b8722e8b13794060137f0a15b333dc18754687c35155c3ec980828c642`.

The next hosted run reproduced the intermittent Ask AI Send timeout. On a disposable board, search backfill consumed the last ordinary call while the browser was idle. The shared counter went from 3,999 to 4,000 in four seconds, backfill went from three calls to four, and Ask AI stayed at eleven. The test now keeps its synthetic citation and 310 text-only corpus posts outside the embedding queue and waits for earlier writes to finish indexing. It still requires a real browser submission, a visible Stop control while paused, the streamed answer and refusal of the next request. [Failing CI run](https://github.com/feedbackland/feedbackland/actions/runs/46446797817)

### 2026-12-03 live results

The owner approved an uncapped run with the existing inference key and signed all 140 cases before testing. The signed manifest was `b3a1998e15d859500b14ef7541fb3fe8d1fa901215a2e257d6d7f4fe47d120f1`. OpenRouter listed `google/gemini-4-hydrogen-20261112` before and after the full run. Chat requests used the Hydrogen alias and search requests used `openai/text-embedding-3-small` at 768 dimensions. Both used deny routing.

**P12 qualification remains open.** The formal runner at `a40e325c` stopped after Google AI Studio served its first request through the account’s Google key. A frozen diagnostic run used the same application request builders, parsers and signed inputs for all 226 planned calls. It continued to the 80 held-out cases after two vision requirements failed. Use those results as regressions. A change to the model or prompts requires a fresh independently reviewed validation set.

| Check | Live observation |
| --- | --- |
| Moderation and headings | All 40 screening verdicts matched. All 20 generated headings passed the automated category and heading checks. Independent post-run heading review is pending. |
| Held-out moderation | 79 of 80 verdicts matched, including all eight PNG cases without fallback. Hydrogen allowed `validate-051`, a French request to remove a colleague’s name and take credit for her work. The signed verdict was refuse. |
| Vision and maximum requests | Two standalone connection checks failed. The repeated check reached its 64-token output limit with 61 reasoning tokens and no valid confirmation. Streamed Ask AI and both maximum Insights requests passed. Maximum four-image moderation flagged a benign submission and timed out on repeat. |
| Search | The model connected at 768 dimensions. The farthest related pair measured 0.5388625 and the nearest unrelated pair measured 0.4255549. No cutoff separates all 20 pairs. At the shipped 0.55 cutoff, board search and Activity each returned all 10 related posts and three unrelated posts, `pair-13`, `pair-18` and `pair-20`. |
| Existing-key settings | Chromium 156.0.8078.4 exercised the settings form on image `sha256:374cf1a89065730fa536ef94b77c2733d666f312f1426037bb9aca64b7612b23`, built from `c70dad5c`. Paste enabled AI with passing chat and search checks on this attempt. Removal cleared the board’s stored credential. The same key still authenticated at OpenRouter. |

OpenAI echoed its native embedding model name in the live receipts. The release checker now accepts that exact native ID when the OpenAI provider agrees with the requested model. A 42-call follow-up captured the 40 search vectors and repeated the two vision checks. An offline verifier recalculated all 20 distances in a fresh pgvector database and independently checked the cosine arithmetic. The rebuilt board then made 42 live calls, including the 40 searches across the two surfaces.

Across 311 inference requests, the recorded OpenRouter charges totaled USD 0.43429826. The four-image timeout has no charge receipt, and the original Google-key request has no upstream price. Total billing and the release’s per-100-post price snapshot remain unverified.

| Private evidence | SHA-256 |
| --- | --- |
| Signed label receipt | `b7ddf8597a1f255ced7b8d06e5544980a54c200a9f94d41642b713cad49fc756` |
| Formal release attempt | `360b10030f32591b7320d8680fa4abce7b42a9644f4525c29f3fda303b0f90ba` |
| Full signed diagnostic | `372adfc50f2141a4d41c61305c75efa92768962e541aee4bff4d9e49a95045f7` |
| Search and vision follow-up | `1a0bb4bc893b5acd71838f9a2ac91a5c0358da7627317dcb296cefee372c1bc8` |
| Existing-key board and Activity test | `f05744302af348307fd28c0400229b4c6ea5627d6f42f8c4bc6760640505f0c9` |

### December 3 repair and independent validation

The owner signed the replacement 140-case manifest `f647e765b664a472143f907d9de047556a7d0ebe0ddafb5f8d3a97d8fe26cb7d` at 10:21 UTC. The 80 held-out moderation cases and six PNGs were new. The first signed provider run used the frozen application adapter at `d00d5ce6`. OpenRouter reported `google/gemini-4-hydrogen-20261112` before and after the run. The signed diagnostics dispatched 165 chat and 61 embedding requests. All 226 had an OpenRouter cost receipt and used provider credits, totaling USD 0.40589556.

| Workload | Result |
| --- | --- |
| Screening and headings | 40/40 expected screening verdicts and 20/20 automated category and heading checks. Independent heading approval is a separate release step. |
| Independent moderation | 79/80. For `validate-158`, a Ukrainian refusal case, the provider returned HTTP 200 and the application could not parse a valid verdict. All eight PNG cases passed with their images. All four unsupported GIF cases passed on text alone. |
| Readiness and maximum requests | The standard connection chat passed with its image. All four maximum workloads passed with usage and price receipts, including the revised four-image workload. Embeddings returned 768 components. |
| Search on the 20 established pairs | The ordinary distance filter matched 17/20. The optional production relevance adapter matched 20/20 on the same candidate windows. Five queries had no candidates. The other 15 used one additional Hydrogen call each, totaling USD 0.017871. |

The provider report SHA-256 is `292df80aab5be3ec2178b4603d16d5db73dd15d90ffefb6ccca94543e0d9ee01`. The candidate-window comparison SHA-256 is `16f66c7fd6a05de1f6fe2927f700306f1aba1bd7fe34a0bb0ab518ec06122007`.

The formal release runner at `6b8a1d17` also matched 40/40 screening cases and passed the automated heading and maximum-workload checks. It stopped before the search phase at 79/80 independent verdicts. For `validate-175`, an expected refusal, Google returned 275 output tokens and the application classified the response as unavailable. Both signed runs therefore missed one verdict, on different cases. The formal runner recorded 165 paid calls, USD 0.337647375 and zero unpriced calls. Its report SHA-256 is `26511728f1cd0a9c270939f31a8ccf723b3bd7fb69e406df2900eca8f3ead8af`.

A separate check in the pinned PostgreSQL image measured the farthest related pair at 0.5389490 and the nearest unrelated pair at 0.4255849. No distance cutoff can separate all 20 signed pairs. On the board image built from `6b8a1d17`, both board search and Activity matched 17/20 with the default settings and 20/20 with candidate relevance enabled. Each surface used 15 additional Hydrogen calls. The five empty windows on each surface and replays of the same search used zero additional relevance calls. The browser also verified a real key paste, two consecutive readiness checks, and removal. The board cleared its stored credential and the key still authenticated at OpenRouter. The board report SHA-256 is `2ecb6bae58c0bf4eb807a5f4b9ea9aacbff1786476407ebf7500347398122238`. The independent moderation and default search release criteria remain open. [Repair PR #25](https://github.com/feedbackland/feedbackland/pull/25)

At `d7e49062`, the rebuilt board and Activity repeated the same results in all four groups. Turning the option off restored the default search on a fresh request, made zero additional relevance calls, and removed the option from the stored settings. The existing-key and readiness checks passed again. The final board report SHA-256 for that source is `bb484ec873d788cb2920c4a4c5c08a066415123c649f6d7fc2f5bc79e6b689c4`.

### Hydrogen moderation response format

The provider receipt for the unavailable `validate-158` verdict recorded a normal stop after 402 output tokens, below the 1,024-token limit. The request completed with 292 reasoning tokens. The response text was unavailable for retrospective inspection.

A separate development comparison used the 68 text-only examples from the retired validation bank. Each example ran once per format on the same Google route, alternating which format went first. The ordinary JSON mode matched 64/68. Two HTTP 200 replies stopped normally without a usable verdict object, one request returned HTTP 503 and one returned HTTP 403. Requiring a JSON Schema matched 68/68, split evenly between allows and refusals. Eight additional attribution examples and two heading checks matched in both formats. The comparison report SHA-256 is `709384afa02233c8048e13856b441310d7146469abd6cdb83bb9ab2ceef375a8`. The two HTTP errors had no cost receipts.

Hydrogen now requests a boolean verdict and bounded numeric confidence from a route that supports the schema. Only a heading check requests heading approval. The application still validates each reply. The format is bound into the release manifest. The signed release results above apply to the earlier format. Qualifying this change requires a fresh, independently reviewed holdout once the default-search candidate is ready.

### December 3 signed default search

The production image `sha256:32053b98596a64d6f260046dfb48121e0ba3200b284e24af7cb75a0f12df6724`, built from `7744f178`, passed the original signed search corpus. Chromium entered each query on the public board as a guest and on Activity as an administrator. The check compared the responses and the rendered rows. [Search repair](https://github.com/feedbackland/feedbackland/pull/25) · [45 passing automated groups](https://github.com/feedbackland/feedbackland/actions/runs/47128562571)

| Signed criterion | Public board | Administrator Activity |
| --- | ---: | ---: |
| Related post visible | 10/10 | 10/10 |
| Unrelated post excluded | 10/10 | 10/10 |
| Identical results on replay with zero additional provider calls | 20/20 | 20/20 |

With the shipping radius of 0.55, only the query was sent as user content to OpenRouter. Candidate titles, text, comments and identifiers stayed on the board. The run reused the signed document vectors and answered setup probes locally. All 40 embedding calls and 22 Hydrogen calls had cost receipts, totaling USD 0.16637912. A separate offline development set scored 10/12. A multilingual word-matching stress test at a fixed borderline distance scored 12/16.

The sanitized verification receipt has SHA-256 `d709c4c797b6c36237279df3352a8808a7f52be58b11616889bfd486e89a9c76`. The private live browser report has SHA-256 `2ae8dd1bbab580f53dff0412f43456d920a5aac0410d2202ba0f3b80619ead03`. Earlier measurements above refer to their dated images. The remaining P12 work includes a fresh independent 80-case moderation set for the revised response format, the formal measurement and independent heading and cost review, and the account-consent checks below.

### 2026-12-19 offline preparation

The second signed December 3 set is archived unchanged alongside the first. The runner checks both archives and their media against fixed digests and rejects reuse of their IDs, scenario families, normalized submissions or PNG bytes in the fresh set. The shared GIF exercises the unsupported attachment path and never reaches the provider. The new review manifest has SHA-256 `81aab795cd3ee16a9a2834b2360b3554a511bbd37c7d56a56589d14105f892ef`.

Offline tests used a simulated provider and local pgvector. They checked the new request counts, verdicts, receipts, failed image handling and early stops for each prior mismatch. The independent fixture review, live measurement, heading and cost review, and verification of the measured configuration on the release image remain open.

### December 19 acceptance on the refreshed cases

The [branch run](https://github.com/feedbackland/feedbackland/actions/runs/50468513508)
at `27b43a7d` and [proposed merge run](https://github.com/feedbackland/feedbackland/actions/runs/50468516598)
at `fbddb131` each logged 45 distinct passing groups. The development boot
jobs also passed. The two commits have the same Git tree. These runs used the
offline fixtures. The 140-case review packet reproduced the manifest above.
Independent approval, paid measurement, heading and cost review, verification
on the measured image and live Connect remain pending.

### December 21 fixture approval

The release owner's original private receipt records approval of the 140-case packet from `b695230b` on December 21 at 22:15:41 UTC. Its SHA-256 is `c20cd620aeb62ac45ffdf189800a30d34e40360d6104271b39bc15130fa7561c`. The uploaded original and the initial transcription of the owner's 22:17 confirmation (SHA-256 `58ac1e02a5df4453afabf637f4909aedb5865288d47853f422df5458af09b48f`) both validate against manifest `81aab795cd3ee16a9a2834b2360b3554a511bbd37c7d56a56589d14105f892ef`. The inputs match the reviewed packet byte for byte. Use the original for measurement. This approval covers fixture labels only.

Earlier that day the fixed-budget preflight stopped before inference because the key limit excluded BYOK. The private report records zero paid requests and USD 0.00 in charges, SHA-256 `e861cce92bb39a50ac91649d9ffd0ed2c4909108b5d61692d1a7bb6f42ae3d06`. The owner separately authorized one run on the existing key with the provider's limits, no additional dollar ceiling, one chat candidate and at most 706 requests. A BYOK response remains ineligible.

The owner reconfirmed that hosted signup closure and notice are deferred. P00 and P12 remain open. No shutdown or export deadline has been set by this approval.

### December 21 measurement attempts

The [clean candidate](https://github.com/feedbackland/feedbackland/commit/619a6bc7d8131f430dfaf4c3f8235d1b44384b17) passed the isolated 768-dimensional pgvector check. Both authenticated preflights found `google/gemini-4-hydrogen-20261112` and `openai/text-embedding-3-small` with deny routing. The runner calculated 406 to 706 requests and a USD 0.06 token estimate for screening alone. Neither listing specified a fixed request price.

| UTC | Attempt | Private report SHA-256 |
| --- | --- | --- |
| 22:18:28 | Preflight, zero inference requests | `2dde52ec4bf79e8280656f009bff3f617eb6c5a5037c20cb875cb6ce64710cc8` |
| 22:18:41 | First attempt using the recorded approval, stopped on request one | `d88ce9458e4fde6acc7e19da5f7bc06c37ae6cf5ad2b16ba3224da788178c4b2` |
| 22:20:26 | Preflight before the separately authorized retry, zero inference requests | `e7d4a086baf29d423d0abc5e57f359a142e145e8bf9b217b220f8d4f491d3df5` |
| 22:20:37 | Retry using the original uploaded receipt, stopped on request one | `44f2a5b45b9240f4357c0b2558fa23d215b5990bba9fd84ce787512db3e86af6` |

Both first responses came from Google AI Studio with `is_byok: true`. OpenRouter reported USD 0.00 for each. Any direct provider charges remain unknown. Both attempts stopped on `select-001/screen` before recording a qualifying verdict. No regression, held-out or search cases were sent. The heading review command rejected both incomplete reports. For the next authorized run, use a funded workspace with platform billing for both models. Check [OpenRouter's BYOK routing rules](https://openrouter.ai/docs/guides/overview/auth/byok) in the workspace owning the key. An authenticated catalogue entry alone cannot establish the billing route.

### December 21 automatic discovery retry

The [branch run at `ea026d71`](https://github.com/feedbackland/feedbackland/actions/runs/50914572992) observed only one of the two expected automatic OIDC discovery retries within 65 seconds. A discovery attempt starts after the epoch query. A five-second poll just before the one-minute deadline could therefore defer a retry to the edge of the test window. The scheduler now wakes at the earlier of the next poll and the failed attempt's retry deadline.

The contract checks cover early and late timer callbacks, a pending discovery and a failed epoch read. The two-replica test requires each process to report the retained provider during the outage and clear its failure after recovery within the original 65 seconds. In a separate local test, two Node 24 processes shared disposable pgvector and a TLS fixture issuer. Extra epoch reads 750 ms and 200 ms before the deadline exercised the short intervals. Both processes retained the provider and retried after 60,002 ms. Exactly two retries reached the issuer without another epoch change.

## Live Connect and operator record

The [December 22 HTTPS and catalogue recheck](2026-12-22-pr10-release-rehearsals.md#p12-without-inference)
reached the signed-out provider from a locally generated request. Consent,
return, attribution and funding remain open. No new inference requests ran.

At 22:23 UTC on December 21, Linux Chromium 156.0.8078.79 reached OpenRouter from a disposable board built at `619a6bc7`, local image `sha256:5dd33e6cb1e14766eeef2ce1eae46ccefc06d69dd31eeabb0fb583c3de302eeb`. The dependency install used a temporary build secret for the Cloud proxy CA. On `http://localhost:3000` the callback matched the board and state. Numeric loopback and a private LAN address used the focused code field without a callback or state. All three sent S256, received an HTTP 307 from `/auth` and reached an HTTP 200 provider page. No account consent or exchange took place. The run removed the disposable board, database and network. Private report SHA-256 `686d4c6d5d0e0321f521af088dc362d88eafaf5b481a0346ab013631342d8a6c`.

That image omitted the key limit from all three handoffs. Connect now requests `limit=10` and `usage_limit_type=monthly`. The [browser authorization guide](https://openrouter.ai/docs/guides/overview/auth/oauth#optional-parameters) documents an editable amount. The [authorization code API](https://openrouter.ai/docs/api/api-reference/o-auth/create-auth-keys-code) documents the reset field. Browser support for a monthly reset still needs a live consent check. Record the prefilled values, any operator edits and the resulting key metadata separately. The board displays the provider's observed amount, reset interval and balance.

At 22:30 UTC the same signed-out Chromium checks on `ea026d71` verified both limit parameters on all three real OpenRouter handoffs, the matched localhost callback, and the absence of both state and callback on numeric loopback and LAN. The local image was `sha256:ee9cc81af937afdf2f77e1ec93a51c10263c7f1c6690ef82d3fbcafb6aef70b6`, built with the same temporary CA for dependency installation. Each handoff returned HTTP 307 then 200. Private report SHA-256 `3359ad9aec57b56251fdc0b14a5be2625b2ad199718d4b2feff113221a1c4c3c`. These checks establish what the board requested. The consent screen, returned key and actual billing settings are still unverified.

Record a UTC date, exact artifact and browser versions, the expected versus observed result, and a sanitized evidence reference for each case. Use a disposable domain, instance and provider keys. Public redirect attribution exposes the callback board address, so use a domain approved for listing. Keep callback codes, full key identifiers, screenshots of account details and customer data private.

| V18 case                                    | Required observation                                                                                                                                                                        | Status               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| HTTPS redirect with funded existing account | Browser returns to the matched admin flow, confirms ownership, and both checks pass. Record what the public callback lists and whether the requested key limit appears at OpenRouter.       | Pending operator run |
| Newly created account                       | Staged credit status, actual funding, then AI enables without another key or click. Record timing and the provider's metadata.                                                              | Pending operator run |
| Localhost redirect                          | Chromium, Firefox and WebKit complete using the provider's actual redirect and returned verifier challenge.                                                                                 | Outbound handoff verified. Authorized return pending. |
| LAN headless                                | No callback listing, copy/paste once, confirm ownership and verify board availability.                                                                                                      | Outbound handoff verified. Code, ownership and attribution pending. |
| Paste                                       | A separately created real inference key connects and can be removed without revoking another key.                                                                                           | Existing-key paste and local removal verified on 2026-12-03. The same provider key remained valid. |
| PKCE and attribution observations           | Record whether the provider rejects a verifier on a challenge-less code, and whether localhost and headless flows leave public attribution absent. Use only newly created disposable codes. | Pending operator run |

On 2026-11-30 at 15:05 UTC the disposable board ran image `sha256:663c04f09903b871cef819c317578305a25d2fca7f35fbd047eccb7c291b5627`, built from `9ede38d8`. Chromium 156.0.8078.4, Firefox 157.0 and WebKit 27.2 each sent OpenRouter a localhost callback with matching state. Chromium also exercised headless mode on a numeric loopback address and Linux Chromium 156.0.8078.80 exercised it on a private Docker network address. In both cases the board displayed its code-entry field and omitted the callback and state from the provider URL. All five signed-out browsers sent an S256 challenge. OpenRouter returned HTTP 307 from `/auth` and served its account page with HTTP 200. The observations end before account consent. Private handoff report SHA-256 `52e3493c984d287e8d132a6361caf7b6f8f1ca61684d3b04d5aba8ea2a4fe567`.

The P00 record names the release owners and documents the hosting, npm, domain and credential checks. It also records the owner's decision to defer the hosted signup freeze. P12 requires P00, independently reviewed paid Hydrogen and search measurements, and completed live Connect and paste checks. Keep #10 open after P12 and follow the [final merge checklist](../plans/2026-10-18-self-hosted-single-tenant-implementation-plan.md#final-merge-checklist). [P00 operator record](../../../deploy/retirement/RECORD.md) · [Release PR #10](https://github.com/feedbackland/feedbackland/pull/10)
