import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { outputTokens } from "../lib/ai-request-limits";
import { retryModerationAsText } from "../lib/llm/content";
import { validCosineVector } from "../lib/vector-values";
import { calibrationWidth, searchCutoff } from "./ai-calibration-search";
import { releaseFixtures, sha256 } from "./ai-release-fixtures";
import { releaseRequestShapes } from "./ai-release-shapes";
import {
  estimateEmbeddingCost,
  matchesChatReceipt,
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
  provider: z.string().optional(),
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
    assert.equal(
      verdict,
      last.reason === "provider-refusal" ? "refuse" : "unavailable",
    );
  }
  return rows;
}
const evidence = z.object({
  format: z.literal(2),
  source: z.literal("openrouter"),
  status: z.literal("measured"),
  date: z.iso.datetime(),
  completedAt: z.iso.datetime(),
  sourceCommit: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  labelReview: z.unknown(),
  fixtureManifest: z.unknown(),
  privacy: z.object({ data_collection: z.literal("deny") }).strict(),
  catalogue: z.object({ eligible: z.number().int().positive() }),
  bounds: z.object({
    maxUsd: money.positive(),
    maxRequests: z.number().int().positive(),
    maxCandidates: z.number().int().positive(),
  }),
  candidates: z.array(
    z.object({
      model: z.string(),
      version: z.string().optional(),
      eligible: z.boolean(),
      readiness: z.boolean(),
      maximumShapes: shapes,
      averagePostChatUsd: money.nullable(),
      screening: z.array(outcome),
      titles: z.array(
        z.object({
          id: z.string(),
          heading: z.string().optional(),
          passed: z.boolean(),
          screened: z.boolean(),
          category: z.string().optional(),
        }),
      ),
    }),
  ),
  holdout: z.array(outcome),
  maximumShapes: shapes,
  attempts: z.array(receipt),
  paidRequests: z.number().int().positive(),
  unpricedRequests: z.number().int().nonnegative(),
  observedCostUsd: money,
  result: z.object({
    chatModel: z.string(),
    embeddingModel: z.string(),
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
      searchMaxDistance: z.number().min(0).max(2),
      distances: z.array(pair.extend({ distance: z.number().min(0).max(2) })),
    }),
    searchVectors: z.array(pair.extend({ query: vector, document: vector })),
  }),
});
export function validateMeasuredReport(
  bytes: Buffer,
  approval: unknown,
  fixtures: Awaited<ReturnType<typeof releaseFixtures>>,
) {
  const parsed = evidence.safeParse(JSON.parse(bytes.toString("utf8")));
  assert(
    parsed.success,
    "Incomplete or unsupported private calibration evidence",
  );
  const report = parsed.data;
  const result = report.result;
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
  assert(
    Date.parse(report.completedAt) >= Date.parse(report.date),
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
      report.observedCostUsd <= report.bounds.maxUsd,
    "Measurement exceeds its bounds",
  );
  assert.equal(report.candidates.length, report.catalogue.eligible);
  assert(report.candidates.length <= report.bounds.maxCandidates);
  assert.equal(
    new Set(report.candidates.map((c) => c.model)).size,
    report.candidates.length,
  );
  const expectedShapes = releaseRequestShapes().map(({ id }) => ({
    id,
    passed: true,
  }));
  const examples = fixtures.selection.filter((f) => f.category);
  const verdicts = (cases: typeof fixtures.selection) =>
    cases.map((f) => ({ id: f.id, expected: f.verdict, actual: f.verdict }));
  const expectedSelection = verdicts(fixtures.selection);
  for (const c of report.candidates) {
    assert.equal(c.screening.length, fixtures.selection.length);
    const attempts = report.attempts.filter(
      (a) => a.requestedModel === c.model,
    );
    for (const [i, f] of fixtures.selection.entries()) {
      const actual = c.screening[i];
      assert.equal(actual.id, f.id);
      assert.equal(actual.expected, f.verdict);
      moderationReceipts(attempts, c, f.id + "/screen", actual.actual);
    }
    assert.equal(
      c.eligible,
      c.readiness &&
        isDeepStrictEqual(c.maximumShapes, expectedShapes) &&
        isDeepStrictEqual(c.screening, expectedSelection) &&
        c.titles.length === examples.length &&
        c.titles.every((t) => t.passed),
      "Eligibility differs from the measured selection and readiness results",
    );
    if (!c.eligible) continue;
    const checked = (id: string) => {
      const a = attempts.filter((a) => a.case === id);
      assert(
        a.length === 1 &&
          a[0].state === "passed" &&
          matchesChatReceipt(a[0], c),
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
      const t = c.titles[i];
      assert(
        t.id === f.id &&
          t.heading &&
          t.category === f.category &&
          t.passed &&
          t.screened,
        "Missing reviewed heading",
      );
      const title = checked(f.id + "/title");
      const moderation = moderationReceipts(
        attempts,
        c,
        f.id + "/heading-screen",
        "allow",
      );
      assert(
        title.costUsd !== null && moderation.every((a) => a.costUsd !== null),
        "Unknown candidate cost",
      );
      total += title.costUsd + moderation.reduce((s, a) => s + a.costUsd!, 0);
    }
    assert.equal(c.averagePostChatUsd, total / examples.length);
  }
  const winner = report.candidates
    .filter((c) => c.eligible)
    .sort(
      (a, b) =>
        a.averagePostChatUsd! - b.averagePostChatUsd! ||
        a.model.localeCompare(b.model, "en"),
    )[0];
  assert(
    winner &&
      winner.model === result.chatModel &&
      isDeepStrictEqual(report.maximumShapes, expectedShapes),
    "Selected model differs from measured winner",
  );
  assert(
    isDeepStrictEqual(report.holdout, verdicts(fixtures.heldOut)),
    "Held-out validation is incomplete",
  );
  for (const test of fixtures.heldOut) {
    moderationReceipts(
      report.attempts,
      winner,
      test.id + "/screen",
      test.verdict,
    );
  }
  const embeddings = [];
  for (const id of [
    "diagnostic-embedding",
    ...fixtures.search.flatMap((p) => [p.id + "/query", p.id + "/document"]),
    ...examples.map((f) => f.id + "/post-embedding"),
  ]) {
    const rows = report.attempts.filter((a) => a.case === id);
    const [row] = rows;
    assert(
      rows.length === 1 &&
        row.state === "passed" &&
        row.requestedModel === result.embeddingModel &&
        row.servedModel === result.embeddingModel,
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
    (winner.averagePostChatUsd! + charge.total / examples.length) * 100,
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
    searchCutoff(result.search.distances, result.search.searchMaxDistance)
      .searchMaxDistance,
    result.search.searchMaxDistance,
  );
  return {
    result,
    measurementCommit: report.sourceCommit,
    reportSha256: digest,
  };
}
