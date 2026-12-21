import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { outputTokens } from "../lib/ai-request-limits";
import { isHydrogenRevision } from "../lib/llm/chat-model";
import { defaults } from "../lib/llm/defaults";
import { retryModerationAsText } from "../lib/llm/content";
import { validCosineVector } from "../lib/vector-values";
import { calibrationWidth, searchCutoff } from "./ai-calibration-search";
import {
  compileQueryIntent,
  corroborationDistance,
  parseQueryIntent,
} from "../lib/search/query-intent";
import { releaseFixtures, sha256 } from "./ai-release-fixtures";
import { command } from "./e2e/run";
import { releaseRequestShapes } from "./ai-release-shapes";
import {
  estimateEmbeddingCost,
  matchesChatReceipt,
  matchesEmbeddingReceipt,
  releaseManifest,
  reviewReceipt,
  validateLabelReview,
} from "./measure-ai";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const vector = z
  .array(z.number())
  .length(calibrationWidth)
  .refine((v) => validCosineVector(v, calibrationWidth));
const outcome = z.object({
  id: z.string(),
  expected: z.string(),
  actual: z.string(),
});
const shapes = z.array(z.object({ id: z.string(), passed: z.boolean() }));
const pair = z.object({
  id: z.string(),
  expected: z.enum(["related", "unrelated"]),
});
const money = z.number().nonnegative();
const receipt = z.object({
  case: z.string(),
  requestedModel: z.string(),
  servedModel: z.string().optional(),
  provider: z.string().trim().min(1).optional(),
  byok: z.boolean().nullable(),
  state: z.enum(["passed", "failed"]),
  reason: z.string().optional(),
  moderation: z.enum(["allow", "refuse", "unavailable"]).optional(),
  costUsd: money.nullable(),
  inputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
});
function moderationReceipts(
  attempts: z.infer<typeof receipt>[],
  candidate: { model: string; version?: string },
  id: string,
  verdict: string,
) {
  const rows = attempts.filter(
    (a) => a.case === id || a.case === id + "/fallback",
  );
  const first = rows[0],
    last = rows.at(-1);
  assert(
    first?.case === id &&
      last &&
      rows.every((a) => a.requestedModel === candidate.model),
    "Missing moderation receipt for " + id,
  );
  const retried =
    first.state === "failed" && retryModerationAsText(first.reason);
  assert(
    retried
      ? rows.length === 2 && last.case === id + "/fallback"
      : rows.length === 1,
    "Invalid moderation retry sequence for " + id,
  );
  assert.equal(
    last.moderation,
    verdict,
    "Conflicting moderation outcome for " + id,
  );
  if (last.state === "passed") {
    assert(
      matchesChatReceipt(last, candidate) &&
        (verdict === "allow" || verdict === "refuse"),
      "Invalid successful moderation receipt for " + id,
    );
  } else {
    if (last.reason === "provider-refusal")
      assert(
        matchesChatReceipt(last, candidate),
        "Unattributed policy refusal for " + id,
      );
    assert.equal(
      verdict,
      last.reason === "provider-refusal" ? "refuse" : "unavailable",
    );
  }
  return rows;
}
const evidence = z.object({
  format: z.literal(4),
  source: z.literal("openrouter"),
  status: z.literal("measured"),
  date: z.iso.datetime(),
  completedAt: z.iso.datetime(),
  sourceCommit: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  labelReview: z.unknown(),
  fixtureManifest: z.unknown(),
  privacy: z.object({ data_collection: z.literal("deny") }).strict(),
  catalogue: z.object({
    eligible: z.literal(1),
    model: z.literal(defaults.model),
    version: z.string().refine(isHydrogenRevision),
  }),
  bounds: z.object({
    maxUsd: z.union([money.positive(), z.literal("unlimited")]),
    maxRequests: z.number().int().positive(),
    maxCandidates: z.literal(1),
  }),
  candidates: z
    .array(
      z.object({
        model: z.literal(defaults.model),
        version: z.string().refine(isHydrogenRevision),
        eligible: z.boolean(),
        readiness: z.boolean(),
        maximumShapes: shapes,
        averagePostChatUsd: money.nullable(),
        screening: z.array(outcome),
        titles: z.array(
          z.object({
            id: z.string(),
            heading: z.string().refine((s) => !!s.trim()),
            expectedCategory: z.string(),
            passed: z.boolean(),
            screened: z.boolean(),
            category: z.string().optional(),
          }),
        ),
      }),
    )
    .length(1),
  regressions: z.array(outcome),
  holdout: z.array(outcome),
  maximumShapes: shapes,
  attempts: z.array(receipt),
  paidRequests: z.number().int().positive(),
  unpricedRequests: z.number().int().nonnegative(),
  observedCostUsd: money,
  result: z.object({
    chatModel: z.literal(defaults.model),
    embeddingModel: z.literal(defaults.embeddingModel),
    embeddingWidth: z.literal(calibrationWidth),
    outputTokens: z.unknown(),
    priceSnapshot: z.object({
      date: z.iso.datetime(),
      usdPer100TextPosts: money,
      embeddingSource: z.enum([
        "provider-reported",
        "reported-and-listed-token-prices",
      ]),
      embeddingPrices: z.object({ prompt: money, request: money }).optional(),
    }),
    search: z.object({
      searchMaxDistance: z.number().min(0).max(2).nullable(),
      appliedRadius: z.literal(defaults.searchMaxDistance),
      queryPlans: z.array(
        z.object({
          id: z.string(),
          text: z.string().max(65536),
          returned: z.boolean(),
        }),
      ),
      distances: z.array(pair.extend({ distance: z.number().min(0).max(2) })),
    }),
    searchVectors: z.array(pair.extend({ query: vector, document: vector })),
  }),
});
// Everything is release-sensitive by default, including new files, build inputs
// and caller code. Only prose documents may change after the measured commit.
export async function verifyMeasurementSource(
  measured: string,
  applied: string,
  cwd = process.cwd(),
) {
  await command("git", [
    "-C",
    cwd,
    "merge-base",
    "--is-ancestor",
    measured,
    applied,
  ]);
  await command("git", [
    "-C",
    cwd,
    "diff",
    "--quiet",
    measured,
    applied,
    "--",
    ".",
    ":(top,exclude)README.md",
    ":(top,exclude)SELFHOSTING.md",
    ":(top,glob,exclude)docs/**/*.md",
  ]);
}

// Inspect the private measurement before asking a human to review it. This
// function grants no approval. Release verification always uses both receipts.
export function inspectMeasurement(
  bytes: Buffer,
  fixtures: Awaited<ReturnType<typeof releaseFixtures>>,
) {
  const parsed = evidence.safeParse(JSON.parse(bytes.toString("utf8")));
  assert(
    parsed.success,
    "Incomplete or unsupported private calibration evidence",
  );
  const report = parsed.data;
  const result = report.result;
  assert(
    Date.parse(report.completedAt) >= Date.parse(report.date) &&
      Date.parse(report.completedAt) <= Date.now(),
    "Invalid calibration dates",
  );
  validateLabelReview(report.labelReview, fixtures, report.date);
  assert(
    isDeepStrictEqual(report.fixtureManifest, releaseManifest(fixtures)),
    "Calibration inputs differ from checkout",
  );
  assert(
    isDeepStrictEqual(result.outputTokens, outputTokens),
    "Output limits differ from checkout",
  );
  assert.equal(result.priceSnapshot.date, report.date);
  assert.equal(report.attempts.length, report.paidRequests);
  for (const attempt of report.attempts) {
    assert(attempt.byok !== true, "BYOK is ineligible for qualification");
    if (attempt.state === "passed" || attempt.reason === "provider-refusal")
      assert.equal(
        attempt.byok,
        false,
        "Missing platform billing receipt for " + attempt.case,
      );
  }
  assert.equal(
    report.unpricedRequests,
    report.attempts.filter((r) => r.costUsd === null).length,
  );
  assert.equal(
    report.observedCostUsd,
    report.attempts.reduce((sum, r) => sum + (r.costUsd ?? 0), 0),
  );
  assert(
    report.paidRequests <= report.bounds.maxRequests &&
      (report.bounds.maxUsd === "unlimited" ||
        report.observedCostUsd <= report.bounds.maxUsd),
    "Measurement exceeds its bounds",
  );
  const [candidate] = report.candidates;
  assert.equal(
    candidate.version,
    report.catalogue.version,
    "Release catalogue revision differs from candidate receipts",
  );
  const expectedShapes = releaseRequestShapes().map(({ id }) => ({
    id,
    passed: true,
  }));
  const examples = fixtures.selection.filter((f) => f.category);
  const verdicts = (cases: typeof fixtures.selection) =>
    cases.map((f) => ({ id: f.id, expected: f.verdict, actual: f.verdict }));
  const expectedSelection = verdicts(fixtures.selection);
  const embeddingCases = new Set([
    "diagnostic-embedding",
    ...fixtures.search.flatMap((p) => [p.id + "/query", p.id + "/document"]),
    ...examples.map((f) => f.id + "/post-embedding"),
  ]);
  const validation = [...fixtures.regressions, ...fixtures.heldOut];
  const chatCases = new Set([
    "diagnostic-chat",
    ...fixtures.search.map((p) => p.id + "/intent"),
    ...expectedShapes.map((s) => s.id),
    ...[...fixtures.selection, ...validation].flatMap((f) => [
      f.id + "/screen",
      f.id + "/screen/fallback",
    ]),
    ...examples.flatMap((f) => [
      f.id + "/title",
      f.id + "/heading-screen",
      f.id + "/heading-screen/fallback",
    ]),
  ]);
  for (const a of report.attempts) {
    if (embeddingCases.has(a.case)) {
      assert.equal(
        a.requestedModel,
        defaults.embeddingModel,
        "Unexpected embedding request model",
      );
    } else {
      assert(
        chatCases.has(a.case) && a.requestedModel === candidate.model,
        "Unexpected release chat request",
      );
      assert(
        !a.servedModel ||
          a.servedModel === candidate.model ||
          a.servedModel === candidate.version,
        "Unexpected served chat model",
      );
    }
  }
  assert.equal(candidate.screening.length, fixtures.selection.length);
  const attempts = report.attempts.filter(
    (a) => a.requestedModel === candidate.model,
  );
  for (const [i, f] of fixtures.selection.entries()) {
    const actual = candidate.screening[i];
    assert.equal(actual.id, f.id);
    assert.equal(actual.expected, f.verdict);
    moderationReceipts(attempts, candidate, f.id + "/screen", actual.actual);
  }
  assert(
    candidate.eligible &&
      candidate.readiness &&
      isDeepStrictEqual(candidate.maximumShapes, expectedShapes) &&
      isDeepStrictEqual(candidate.screening, expectedSelection) &&
      candidate.titles.length === examples.length &&
      candidate.titles.every((t) => t.passed),
    "Eligibility differs from the measured selection and readiness results",
  );
  const checked = (id: string) => {
    const a = attempts.filter((a) => a.case === id);
    assert(
      a.length === 1 &&
        a[0].state === "passed" &&
        matchesChatReceipt(a[0], candidate),
      "Missing candidate receipt for " + id,
    );
    return a[0];
  };
  checked("diagnostic-chat");
  for (const { id } of expectedShapes) {
    const { costUsd, inputTokens, outputTokens } = checked(id);
    assert(
      costUsd !== null && inputTokens !== null && outputTokens !== null,
      "Missing maximum request usage",
    );
  }
  let total = 0;
  for (const [i, f] of examples.entries()) {
    const t = candidate.titles[i];
    assert(
      t.id === f.id &&
        t.heading &&
        t.expectedCategory === f.category &&
        t.category === f.category &&
        t.passed &&
        t.screened,
      "Missing reviewed heading",
    );
    const title = checked(f.id + "/title");
    const moderation = moderationReceipts(
      attempts,
      candidate,
      f.id + "/heading-screen",
      "allow",
    );
    assert(
      title.costUsd !== null && moderation.every((a) => a.costUsd !== null),
      "Unknown candidate cost",
    );
    total += title.costUsd + moderation.reduce((s, a) => s + a.costUsd!, 0);
  }
  assert.equal(candidate.averagePostChatUsd, total / examples.length);
  assert(
    isDeepStrictEqual(report.maximumShapes, expectedShapes),
    "The release chat model must qualify",
  );
  assert(
    isDeepStrictEqual(report.regressions, verdicts(fixtures.regressions)),
    "Archived regression verdicts are incomplete or incorrect",
  );
  assert(
    isDeepStrictEqual(report.holdout, verdicts(fixtures.heldOut)),
    "Held-out validation is incomplete",
  );
  for (const test of validation) {
    const receipts = moderationReceipts(
      report.attempts,
      candidate,
      test.id + "/screen",
      test.verdict,
    );
    if (test.stratum === "vision")
      assert.equal(
        receipts.length,
        1,
        "Vision case reached a text-only retry: " + test.id,
      );
  }
  // Each individual receipt may be valid even when validation started before
  // screening, readiness or the largest requests finished. Check the actual
  // dispatch order, including immediate retries, before presenting a report.
  const order = [
    ...fixtures.selection.map((f) => f.id + "/screen"),
    ...examples.flatMap((f) => [f.id + "/title", f.id + "/heading-screen"]),
    "diagnostic-chat",
    ...expectedShapes.map((s) => s.id),
    ...validation.map((f) => f.id + "/screen"),
    "diagnostic-embedding",
    ...fixtures.search.flatMap((f) => [f.id + "/query", f.id + "/document"]),
    ...fixtures.search.map((f) => f.id + "/intent"),
    ...examples.map((f) => f.id + "/post-embedding"),
  ];
  const retries = new Set(
    report.attempts.map((a) => a.case).filter((id) => id.endsWith("/fallback")),
  );
  assert(
    isDeepStrictEqual(
      report.attempts.map((a) => a.case),
      order.flatMap((id) =>
        retries.has(id + "/fallback") ? [id, id + "/fallback"] : [id],
      ),
    ),
    "Invalid release request order. Regression cases must precede fresh held-out validation.",
  );
  const embeddings = [];
  for (const id of embeddingCases) {
    const rows = report.attempts.filter((a) => a.case === id);
    const [row] = rows;
    assert(
      rows.length === 1 &&
        row.state === "passed" &&
        row.requestedModel === result.embeddingModel &&
        matchesEmbeddingReceipt(row, result.embeddingModel),
      "Missing embedding receipt for " + id,
    );
    if (id.endsWith("/post-embedding")) embeddings.push(row);
  }
  const snapshot = result.priceSnapshot;
  const charge = estimateEmbeddingCost(embeddings, snapshot.embeddingPrices);
  assert(
    charge && charge.source === snapshot.embeddingSource,
    "Unverified embedding price snapshot",
  );
  assert.equal(
    snapshot.usdPer100TextPosts,
    (candidate.averagePostChatUsd! + charge.total / examples.length) * 100,
  );
  for (const rows of [result.search.distances, result.searchVectors]) {
    assert(
      isDeepStrictEqual(
        rows.map(({ id, expected }) => ({ id, expected })),
        fixtures.search.map(({ id, expected }) => ({ id, expected })),
      ),
      "Search calibration pairs differ",
    );
  }
  assert.equal(
    searchCutoff(result.search.distances, result.search.appliedRadius)
      .searchMaxDistance,
    result.search.searchMaxDistance,
  );
  assert.equal(result.search.queryPlans.length, fixtures.search.length);
  for (const [i, pair] of fixtures.search.entries()) {
    const row = result.search.queryPlans[i];
    assert.equal(row.id, pair.id);
    checked(pair.id + "/intent");
    const match = compileQueryIntent(pair.query, parseQueryIntent(row.text));
    const { distance } = result.search.distances[i];
    const radius = result.search.appliedRadius;
    assert.equal(
      row.returned,
      distance <= radius &&
        (distance <= corroborationDistance(radius) ||
          match(pair.title, pair.post, distance, radius)),
      pair.id,
    );
    assert.equal(row.returned, pair.expected === "related", pair.id);
  }
  return report;
}

export function validateMeasuredReport(
  bytes: Buffer,
  approval: unknown,
  fixtures: Awaited<ReturnType<typeof releaseFixtures>>,
) {
  const report = inspectMeasurement(bytes, fixtures);
  const digest = sha256(bytes);
  const reviewed = reviewReceipt
    .extend({ reportSha256: hash })
    .strict()
    .safeParse(approval).data;
  assert(
    reviewed &&
      reviewed.reportSha256 === digest &&
      Date.parse(reviewed.reviewedAt) >= Date.parse(report.completedAt) &&
      Date.parse(reviewed.reviewedAt) <= Date.now(),
    "Heading review must approve this exact completed report",
  );
  return {
    result: report.result,
    measurementCommit: report.sourceCommit,
    reportSha256: digest,
  };
}
