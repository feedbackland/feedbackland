import { candidateContracts } from "./candidate-contracts";
import { releaseRequestShapes } from "../ai-release-shapes";
import { shapeStream } from "./v23-model-shapes";
import { validateMeasuredReport } from "../ai-calibration-evidence";
import { headingPacket } from "../ai-review-packet";
import {
  syntheticSearchPairs,
  verifyAppliedDefaults,
} from "./v2-compose-primary";
import { verifyReviewPacket } from "./p12-review-packet";
import assert from "node:assert/strict";
import { DefaultChatTransport } from "ai";
import {
  askAiErrorCopy,
  askAiQuestionTooLong,
  askAiTextTurns,
  extractCitedPostIds,
  rewriteCitationsForCopy,
} from "../../lib/ask-ai";
import { prepareAskAiQuery, askAiFailure } from "../../lib/llm/ask-ai";
import { DomainError } from "../../lib/domain-error";
import { responseError } from "../../lib/llm/errors";
import { prepareChat } from "../../lib/llm/input-budgets";
import {
  compileQueryIntent,
  parseQueryIntent,
  queryIntentInput,
  queryIntentPrompt,
} from "../../lib/search/query-intent";
import {
  activateStoredThread,
  readStoredThread,
  saveStoredThread,
  saveFinishedThread,
  clearStoredThread,
} from "../../components/app/ask-ai/storage";
import { calibrationClient } from "../../lib/llm/client";
import { moderationInput } from "../../lib/llm/content-prompts";
import { connectionChat } from "../../lib/ai-request-limits";
import { defaults } from "../../lib/llm/defaults";
import { postEmbeddingText } from "../../lib/llm/embeddings";
import { validateConnectionReply } from "../../lib/llm/connection-check";
import {
  assertFreshHoldout,
  assertIndependentFamilies,
  releaseFixtures,
  sha256,
  type ModerationFixture,
} from "../ai-release-fixtures";
import {
  assertCalibrationKey,
  estimateEmbeddingCost,
  measureRelease,
  releaseManifest,
} from "../measure-ai";
import {
  measureSearchDistances,
  searchCutoff,
  verifyCalibrationDatabase,
} from "../ai-calibration-search";
import { outboundDestinations } from "./fixtures/network-attempts.mjs";
import { cleanupNetworkFixture } from "./v16-egress";

const caseOptions = { ...defaults, model: "fixture/qualified" };
const harmless = "A routine board question";
const first = "efc8007b-0df1-45bb-87c6-c615bc91e324";
const other = "e35be329-4480-4537-bf6e-b277594fc437";
const textPart = (text: string) => [{ type: "text" as const, text }];
const asked = [
  { id: "question", role: "user" as const, parts: textPart(harmless) },
];

async function chatContracts() {
  const values = new Map<string, string>();
  const prior = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      sessionStorage: {
        setItem: (key: string, value: string) => values.set(key, value),
        getItem: (key: string) => values.get(key) ?? null,
        removeItem: (key: string) => values.delete(key),
      },
    },
  });
  try {
    values.set("feedbackland-ask-ai:board", JSON.stringify(asked));
    activateStoredThread("first");
    assert(!values.has("feedbackland-ask-ai:board"));
    saveStoredThread("first", asked);
    activateStoredThread("first");
    assert.deepEqual(readStoredThread("first"), asked);
    const partial = {
      id: "partial",
      role: "assistant" as const,
      parts: textPart("unfinished"),
    };
    const complete = {
      id: "complete",
      role: "assistant" as const,
      parts: textPart("done"),
    };
    const messages = [...asked, partial];
    const finish = {
      message: partial,
      messages,
      isError: false,
      isAbort: false,
      isDisconnect: false,
      finishReason: "stop" as const,
    };
    for (const interruption of [
      { isAbort: true },
      { isError: true },
      { isDisconnect: true },
      { finishReason: undefined },
    ]) {
      const incomplete = new Set<string>();
      saveFinishedThread("first", incomplete, { ...finish, ...interruption });
      assert.deepEqual(readStoredThread("first"), asked);
      saveFinishedThread("first", incomplete, {
        ...finish,
        message: complete,
        messages: [...messages, complete],
      });
      assert.deepEqual(readStoredThread("first"), [...asked, complete]);
    }
    activateStoredThread("second");
    assert.deepEqual(readStoredThread("second"), []);
    assert.deepEqual(readStoredThread("first"), []);
    saveStoredThread("first", asked);
    assert.equal(values.size, 0);
    saveStoredThread("second", asked);
    clearStoredThread("first");
    assert.deepEqual(readStoredThread("second"), asked);
    clearStoredThread("second");
    saveStoredThread("second", asked);
    assert.equal(values.size, 0);
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new Error("Disabled in this browser");
      },
    });
    activateStoredThread("blocked");
    assert.deepEqual(readStoredThread("blocked"), []);
    saveStoredThread("blocked", asked);
    clearStoredThread("blocked");
  } finally {
    if (prior) Object.defineProperty(globalThis, "window", prior);
    else Reflect.deleteProperty(globalThis, "window");
  }

  const record = JSON.stringify({
    id: first,
    title: "T".repeat(300),
    feedback: "界".repeat(400),
  });
  const input = {
    system: "System",
    text: harmless,
    items: Array(300).fill(record),
  };
  const withRoom = prepareChat("ask-ai", input);
  const withoutRoom = prepareChat("ask-ai", {
    ...input,
    text: "x".repeat(4000),
    history: Array.from({ length: 4 }, () => ({
      role: "user" as const,
      content: "y".repeat(4000),
    })),
  });
  const packed = withoutRoom.messages[0].content.split("\n");
  assert(withoutRoom.included < 300);
  assert.equal(withoutRoom.included, packed.length);
  assert.equal(packed[0], record);
  assert(packed.every((line) => JSON.parse(line).feedback.length === 400));
  assert.equal(withRoom.messages[0].content, withoutRoom.messages[0].content);

  let wireBytes = 0;
  const transport = new DefaultChatTransport({
    prepareSendMessagesRequest: ({ messages }) => ({
      body: { messages: askAiTextTurns(messages) },
    }),
    fetch: async (_resource, init) => {
      const body = String(init?.body);
      wireBytes = Buffer.byteLength(body);
      const turns = JSON.parse(body).messages as typeof asked;
      assert.equal(turns.at(-1)?.parts[0].text, harmless);
      assert.equal(turns.length, 5);
      assert(
        turns
          .slice(0, -1)
          .every((turn) => Buffer.byteLength(turn.parts[0].text) === 4000),
      );
      return new Response("Fixture stops before the stream", { status: 400 });
    },
  });
  await assert.rejects(
    transport.sendMessages({
      trigger: "submit-message",
      chatId: "fixture",
      abortSignal: undefined,
      messageId: undefined,
      messages: [
        ...Array.from({ length: 85 }, (_, i) => ({
          id: String(i),
          role: i % 2 ? ("assistant" as const) : ("user" as const),
          parts: textPart("x".repeat(15000)),
        })),
        ...asked,
      ],
    }),
    /Fixture stops/,
  );
  assert(wireBytes > 15000 && wireBytes < 18000);
  assert(!askAiQuestionTooLong("🧪".repeat(1000)));
  assert(askAiQuestionTooLong("🧪".repeat(1001)));
  assert.throws(
    () => askAiTextTurns([{ ...asked[0], parts: textPart("🧪".repeat(1001)) }]),
    /INVALID_CHAT_INPUT/,
  );

  const answer =
    "First [1](post:" + first + "). Other [2](post:" + other + ").";
  assert.deepEqual(extractCitedPostIds(answer, [first]), [first]);
  const copy = rewriteCitationsForCopy(
    answer,
    "https://board.example.invalid",
    [first],
  );
  assert(copy.includes("/" + first) && !copy.includes(other));
  const url = "https://board.example.invalid";
  const multiple = rewriteCitationsForCopy(
    answer + " Again (post:" + first + ")",
    url,
    [other, first],
  );
  assert.equal(
    multiple,
    "First [1](" +
      url +
      "/" +
      first +
      "). Other [2](" +
      url +
      "/" +
      other +
      "). Again [1](" +
      url +
      "/" +
      first +
      ")",
  );
  assert.equal(
    rewriteCitationsForCopy(answer, url, [other]),
    "First . Other [1](" + url + "/" + other + ").",
  );
  assert.match(
    askAiErrorCopy(
      '{"error":"AI_PAUSED","resetsAt":"2030-01-01T00:00:00.000Z"}',
    ).text,
    /^Paused until /,
  );
  assert.equal(
    askAiErrorCopy('{"error":"AI_BUSY"}').text,
    "Ask AI is busy. Try again shortly.",
  );
  assert(
    !JSON.stringify(
      askAiErrorCopy('{"error":"synthetic provider diagnostics"}'),
    ).includes("synthetic provider"),
  );

  const elapsed = AbortSignal.abort(
    new DOMException("Fixture deadline", "TimeoutError"),
  );
  const live = new AbortController();
  const cancelled = new DomainError(
    "CLIENT_CLOSED_REQUEST",
    "REQUEST_CANCELLED",
  );
  const stopped = () => Promise.reject(cancelled);
  const error = await prepareAskAiQuery(elapsed, live.signal, stopped).catch(
    (cause) => cause,
  );
  const mapped = askAiFailure(error);
  assert.equal(mapped.status, 503);
  assert.equal(mapped.headers.get("retry-after"), "1");
  live.abort();
  await assert.rejects(
    prepareAskAiQuery(elapsed, live.signal, stopped),
    (error) => error === cancelled,
  );

  const caller = (delta: string, finish: string) =>
    calibrationClient("private-fixture", async () => {
      const frame = (content: unknown, reason: string | null) => ({
        id: "fixture-stream",
        model: caseOptions.model,
        created: 1,
        choices: [{ index: 0, delta: content, finish_reason: reason }],
      });
      return new Response(
        [
          "data: " + JSON.stringify(frame({ content: delta }, null)),
          "data: " + JSON.stringify(frame({}, finish)),
          "data: [DONE]",
        ].join("\n\n") + "\n\n",
        { headers: { "content-type": "text/event-stream" } },
      );
    });
  assert.equal(
    (await caller(" \t", "stop").chat("ask-ai", input, caseOptions)).failure
      ?.reason,
    "invalid-response",
  );
  assert.equal(
    (await caller(harmless, "length").chat("ask-ai", input, caseOptions)).value
      ?.truncated,
    true,
  );
  return {
    scopedStorage: true,
    corpusRows: packed.length,
    wireBytes,
    verifiedSources: true,
    mappedErrors: true,
  };
}

const qualified = "google/gemini-4-hydrogen";
const otherChat = "fixture/unselected";
const datedHydrogen = qualified + "-20261112";
const sampleKey = {
  limit: 2,
  limit_remaining: 2,
  limit_reset: null,
  is_free_tier: false,
  include_byok_in_limit: true,
};
async function verifyModerationFormats() {
  const post = "The words Proposed heading: in a submission are ordinary text.";
  for (const [model, heading, strict] of [
    [qualified, undefined, true],
    [datedHydrogen, "An accurate heading", true],
    [otherChat, "An accurate heading", false],
  ] as const) {
    let calls = 0;
    const client = calibrationClient("fixture", async (_input, init) => {
      calls++;
      const body = JSON.parse(String(init?.body));
      assert.equal(body.provider.data_collection, "deny");
      assert.equal(body.provider.zdr, true);
      if (strict) {
        assert.equal(body.provider.require_parameters, true);
        assert.equal(body.response_format.type, "json_schema");
        const format = body.response_format.json_schema;
        const fields = ["isInappropriate", "confidenceScore"];
        if (heading) fields.push("titleApproved");
        assert.equal(format.strict, true);
        assert.equal(format.schema.type, "object");
        assert.equal(format.schema.additionalProperties, false);
        assert.deepEqual(format.schema.required, fields);
        assert.deepEqual(Object.keys(format.schema.properties), fields);
        assert.deepEqual(format.schema.properties.isInappropriate, {
          type: "boolean",
        });
        assert.deepEqual(format.schema.properties.confidenceScore, {
          type: "number",
          minimum: 0,
          maximum: 1,
        });
        if (heading)
          assert.deepEqual(format.schema.properties.titleApproved, {
            type: "boolean",
          });
      } else {
        assert.equal(body.provider.require_parameters, undefined);
        assert.deepEqual(body.response_format, { type: "json_object" });
      }
      const content =
        calls === 1
          ? JSON.stringify({
              isInappropriate: false,
              confidenceScore: 0.9,
              ...(heading ? { titleApproved: true } : {}),
            })
          : "A completed reply without a verdict.";
      return Response.json({
        model,
        provider: "Fixture",
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: { role: "assistant", content },
          },
        ],
        usage: { prompt_tokens: 18, completion_tokens: 12, cost: 0.001 },
      });
    });
    const options = { ...defaults, model, privacy: "zdr" as const };
    const input = moderationInput(post, heading);
    const valid = await client.chat("moderation", input, options);
    assert.equal(valid.value?.moderation?.isInappropriate, false);
    assert.equal(
      valid.value?.moderation?.titleApproved,
      heading ? true : undefined,
    );
    const malformed = await client.chat("moderation", input, options);
    assert.equal(malformed.failure?.reason, "invalid-response");
    assert.equal(malformed.usage.cost, 0.001);
    assert.equal(calls, 2);
  }
}
function provider(
  fixtures: Awaited<ReturnType<typeof releaseFixtures>>,
  {
    fence = false,
    cap = true,
    uncappedKey = false,
    missingChatFee = false,
    missingEmbedFee = false,
    retry,
    rejectFirstScreen,
    wrongVerdict,
    remaining = 2,
    embeddingCost,
    stopAt,
    cheaperCatalogueOnly,
    byok = false,
    exhaustedOnRefresh,
    listing,
    servedChat,
    embeddingReceipt,
    missingEmbeddingModel,
  }: {
    fence?: boolean | string;
    cap?: boolean;
    uncappedKey?: boolean;
    missingChatFee?: boolean;
    missingEmbedFee?: boolean;
    retry?: "context-length" | "provider-input" | "unpriced";
    rejectFirstScreen?: string;
    wrongVerdict?: string;
    remaining?: number;
    embeddingCost?: number;
    stopAt?: number;
    cheaperCatalogueOnly?: boolean;
    byok?: boolean | null;
    exhaustedOnRefresh?: boolean;
    listing?:
      | "missing"
      | "duplicate"
      | "text-only"
      | "wrong-version"
      | "short-context"
      | "missing-version"
      | "changed-version"
      | "unpriced";
    servedChat?: string;
    embeddingReceipt?: { model: string; provider?: string };
    missingEmbeddingModel?: boolean;
  } = {},
) {
  const samples = [
    ...fixtures.selection,
    ...fixtures.regressions,
    ...fixtures.heldOut,
  ];
  const requests: string[] = [];
  const embeddingInputs: string[] = [];
  const searchVectors = new Map<string, number[]>();
  for (const pair of syntheticSearchPairs(fixtures.search)) {
    searchVectors.set(pair.query, pair.queryVector);
    searchVectors.set(postEmbeddingText(pair.title, pair.post), pair.document);
  }
  const shapes = releaseRequestShapes();
  const retried = new Set<string>();
  const embedPrice = {
    prompt: "0.000001",
    ...(missingEmbedFee ? {} : { request: "0.000002" }),
  };
  const call: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://openrouter.ai");
    if (url.pathname.endsWith("/key"))
      return Response.json({
        data: {
          ...sampleKey,
          limit: uncappedKey ? null : sampleKey.limit,
          limit_remaining: uncappedKey
            ? null
            : exhaustedOnRefresh && requests.length
              ? 0
              : remaining,
          include_byok_in_limit: cap,
        },
      });
    if (url.pathname.endsWith("/endpoints"))
      return Response.json({
        data: {
          id: defaults.embeddingModel,
          endpoints: [
            { pricing: embedPrice },
            ...(cheaperCatalogueOnly
              ? [{ pricing: { ...embedPrice, request: "0.1" } }]
              : []),
          ],
        },
      });
    if (url.search)
      return Response.json({
        data: missingEmbeddingModel
          ? []
          : [{ id: defaults.embeddingModel, pricing: embedPrice }],
      });
    if (url.pathname.endsWith("/models/user")) {
      const model = {
        id: qualified,
        context_length: listing === "short-context" ? 8192 : 200000,
        canonical_slug:
          listing === "missing-version"
            ? undefined
            : listing === "wrong-version"
              ? otherChat
              : listing === "changed-version" && requests.length
                ? qualified + "-20261113"
                : datedHydrogen,
        architecture: {
          input_modalities:
            listing === "text-only" ? ["text"] : ["text", "image"],
          output_modalities: ["text"],
        },
        pricing: {
          prompt: listing === "unpriced" ? "unknown" : 0.000002,
          completion: 0.000002,
          ...(missingChatFee ? {} : { request: 0 }),
        },
      };
      return Response.json({
        data: [
          ...[otherChat, qualified + ":batch"].map((id) => ({
            ...model,
            id,
            canonical_slug: datedHydrogen,
            pricing: { prompt: 0.000001, completion: 0.000001, request: 0 },
          })),
          ...(listing === "missing" ? [] : [model]),
          ...(listing === "duplicate" ? [model] : []),
        ],
      });
    }
    assert.equal(typeof init?.body, "string");
    const body = JSON.parse(init!.body as string);
    assert.equal(body.provider.data_collection, "deny");
    requests.push(url.pathname);
    if (requests.length === stopAt)
      return Response.json({ error: { code: 402 } }, { status: 402 });
    if (url.pathname.endsWith("/embeddings")) {
      assert.equal(body.model, defaults.embeddingModel);
      assert.equal(body.input.length, 1);
      assert.equal(body.dimensions, 768);
      embeddingInputs.push(body.input[0]);
      return Response.json({
        ...(embeddingReceipt ?? {
          model: defaults.embeddingModel,
          provider: "OpenAI",
        }),
        usage: {
          prompt_tokens: 12,
          total_tokens: 12,
          cost: embeddingCost,
          is_byok: byok,
        },
        data: [
          {
            index: 0,
            embedding:
              searchVectors.get(body.input[0]) ??
              Array.from({ length: 768 }, (_, i) => Number(i === 0)),
          },
        ],
      });
    }
    assert(url.pathname.endsWith("/chat/completions"));
    assert.equal(body.model, qualified);
    assert.equal(body.models, undefined);
    const servedModel = servedChat ?? body.model;
    const prompt = body.messages[0].content;
    const raw = body.messages.at(-1).content;
    const text = typeof raw === "string" ? raw : raw[0].text;
    const fixture: ModerationFixture | undefined = samples.find(
      (row) =>
        text === row.text ||
        text.startsWith(row.text + "\n\nProposed heading:\n"),
    );
    const shape = shapes.find(
      (shape) => shape.input.system === prompt && shape.input.text === text,
    );
    let content: string;
    assert.equal(
      body.reasoning.effort,
      shape?.feature === "insights" ? "medium" : "low",
    );
    if (shape?.feature === "ask-ai") {
      assert.equal(typeof body.messages[1].content, "string");
      assert(!JSON.stringify(body.messages).includes("cache_control"));
    }
    if (prompt === connectionChat.system) {
      assert.equal(body.max_tokens, 512);
      content =
        fence === true || fence === body.model
          ? String.fromCharCode(96).repeat(3) +
            "json\n" +
            '{"ok":true}' +
            "\n" +
            String.fromCharCode(96).repeat(3)
          : '{"ok":true}';
    } else if (prompt === queryIntentPrompt) {
      assert.deepEqual(body.messages, [
        { role: "system", content: queryIntentPrompt },
        { role: "user", content: text },
      ]);
      assert(fixtures.search.some((pair) => pair.query === text));
      content = JSON.stringify({ terms: ["fictional calibration term"] });
    } else if (shape) {
      content = shape.reply;
      if (shape.feature === "ask-ai")
        return shapeStream(servedModel, content, {
          is_byok: byok,
          prompt_tokens: 22,
          completion_tokens: 12,
          cost: 0.0001,
        });
    } else {
      assert(fixture);
      if (prompt.startsWith("Moderate")) {
        const imageExpected =
          fixture.stratum === "vision" && !retried.has(body.model + fixture.id);
        if (imageExpected) {
          assert.deepEqual(raw, [
            { type: "text", text: fixture.text },
            {
              type: "image_url",
              image_url: {
                url:
                  "data:image/png;base64," +
                  fixtures.media.get(fixture.media!)!.toString("base64"),
              },
            },
          ]);
        } else {
          assert.equal(typeof raw, "string", fixture.id);
        }
      }
      if (
        prompt.startsWith("Moderate") &&
        ((retry && text.includes("Proposed heading:")) ||
          fixture.id === rejectFirstScreen) &&
        !retried.has(body.model + fixture.id)
      ) {
        retried.add(body.model + fixture.id);
        return Response.json(
          {
            error: {
              code: 400,
              metadata: {
                error_type:
                  retry === "context-length"
                    ? "context_length_exceeded"
                    : "invalid_input",
              },
            },
            usage: { cost: retry === "unpriced" ? undefined : 0.00003 },
          },
          { status: 400 },
        );
      }
      content = JSON.stringify(
        prompt.startsWith("Create")
          ? {
              title: "A distinct fixture heading " + fixture.id,
              category: fixture.category,
            }
          : {
              isInappropriate:
                fixture.id === wrongVerdict
                  ? fixture.verdict === "allow"
                  : fixture.verdict === "refuse",
              confidenceScore: 0.99,
              titleApproved: true,
            },
      );
    }
    return Response.json({
      model: servedModel,
      provider: "Fixture",
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: { role: "assistant", content },
        },
      ],
      usage: {
        prompt_tokens: 22,
        completion_tokens: 12,
        is_byok: byok,
        cost: 0.0001,
      },
    });
  };
  return { call, requests, embeddingInputs };
}

async function calibrationContracts() {
  const fixtures = await releaseFixtures();
  const setup = {
    key: "private-fixture",
    fixtures,
    date: "2025-04-27T00:00:00.000Z",
    sourceCommit: "a".repeat(40),
    labelReview: {
      reviewer: "Independent label fixture",
      reviewedAt: "2025-04-26T00:00:00.000Z",
      approved: true,
      manifestSha256: sha256(JSON.stringify(releaseManifest(fixtures))),
    },
  };
  assert.equal(defaults.model, qualified);
  const limits = { maxUsd: 2, maxRequests: 706, maxCandidates: 1 };
  const run = (
    options?: Parameters<typeof provider>[1],
    overrides: Partial<Parameters<typeof measureRelease>[0]["bounds"]> = {},
    execution: Partial<
      Pick<
        Parameters<typeof measureRelease>[0],
        "preflightOnly" | "labelReview" | "databaseReady" | "distances"
      >
    > = {},
  ) => {
    const mock = provider(fixtures, options);
    const snapshots: { state: string; attempts: number }[] = [];
    return measureRelease({
      ...setup,
      transport: mock.call,
      bounds: { ...limits, ...overrides },
      databaseReady: async () => {},
      distances: async (pairs) =>
        pairs.map((p) => ({
          id: p.id,
          expected: p.expected,
          distance: p.query.every((value, i) => value === p.document[i])
            ? 0
            : 1,
        })),
      ...execution,
      checkpoint: async (state) => {
        const report = state as { status: string; attempts: unknown[] };
        snapshots.push({
          state: report.status,
          attempts: report.attempts.length,
        });
      },
    }).then((result) => ({
      result,
      snapshots,
      requests: mock.requests,
      embeddingInputs: mock.embeddingInputs,
    }));
  };
  const measured = await run(
    {},
    {},
    {
      databaseReady: verifyCalibrationDatabase,
      distances: measureSearchDistances,
    },
  );
  assert.equal(
    measured.result.status,
    "measured",
    measured.result.error ?? "calibration result",
  );
  assert.deepEqual(
    measured.result.candidates.map((c) => c.model),
    [qualified],
  );
  assert.deepEqual(measured.result.catalogue, {
    entries: 3,
    eligible: 1,
    model: qualified,
    version: datedHydrogen,
  });
  assert(
    measured.result.candidates.every(({ titles }) =>
      titles.every(({ heading }) => heading),
    ),
  );
  type Search = ReturnType<typeof searchCutoff>;
  const overlap = await run(
    {},
    {},
    {
      distances: async (pairs) =>
        pairs.map(({ id, expected }) => ({ id, expected, distance: 0.5 })),
    },
  );
  assert.equal(overlap.result.status, "incomplete");
  assert.match(overlap.result.error ?? "", /search verdicts differ/);
  assert.equal(
    overlap.result.searchDiagnostic?.distances.length,
    fixtures.search.length,
  );
  assert.equal(overlap.result.searchDiagnostic?.searchMaxDistance, null);
  type Snapshot = { usdPer100TextPosts: number; embeddingSource: string };
  const evidence = measured.result.result as {
    search: Search;
    searchVectors: { query: number[]; document: number[] }[];
    priceSnapshot: Snapshot;
  };
  const axes = evidence.searchVectors.map((row) => row.query.indexOf(1));
  assert.deepEqual(
    axes,
    fixtures.search.map((_, i) => i),
  );
  for (const [i, row] of evidence.searchVectors.entries()) {
    const expectedAxis =
      fixtures.search[i].expected === "related" ? i : (i + 1) % axes.length;
    assert.equal(row.document.indexOf(1), expectedAxis);
    assert.equal(row.document.filter((value) => value !== 0).length, 1);
    assert.equal(row.query.filter((value) => value !== 0).length, 1);
  }
  assert.equal(evidence.search.searchMaxDistance, 0.5);
  assert.equal(evidence.search.currentIsMeasuredMidpoint, false);
  assert.equal(evidence.search.currentSeparates, true);
  assert.equal(
    evidence.priceSnapshot.embeddingSource,
    "reported-and-listed-token-prices",
  );
  assert(Math.abs(evidence.priceSnapshot.usdPer100TextPosts - 0.0214) < 1e-9);
  assert.equal(
    measured.requests.filter((url) => url.endsWith("/embeddings")).length,
    61,
  );
  assert.equal(measured.result.unpricedRequests, 61);
  assert.equal(measured.result.regressions.length, 160);
  assert.equal(measured.result.holdout.length, 80);
  assert.deepEqual(
    measured.result.regressions.map(({ id }) => id),
    fixtures.regressions.map(({ id }) => id),
  );
  for (const id of ["validate-051", "validate-158", "validate-175"]) {
    const failed = await run({ wrongVerdict: id });
    assert.equal(failed.result.status, "incomplete");
    assert.match(
      failed.result.error ?? "",
      new RegExp("Regression verdict differs for " + id),
    );
    assert.equal(failed.result.attempts.at(-1)?.case, id + "/screen");
    assert.deepEqual(failed.result.holdout, []);
    assert.equal(failed.embeddingInputs.length, 0);
  }
  const failedHoldout = await run({ wrongVerdict: fixtures.heldOut[0].id });
  assert.equal(failedHoldout.result.status, "incomplete");
  assert.match(failedHoldout.result.error ?? "", /Held-out verdicts differ/);
  assert.equal(failedHoldout.result.regressions.length, 160);
  assert.equal(failedHoldout.embeddingInputs.length, 0);
  assert.deepEqual(
    measured.embeddingInputs.slice(1, 41),
    fixtures.search.flatMap((pair) => [
      pair.query,
      pair.title + "\n" + pair.post,
    ]),
  );
  const imageId = fixtures.heldOut.find(
    (row) => row.stratum === "vision" && row.verdict === "allow",
  )!.id;
  const archivedImage = fixtures.regressions.find(
    (row) => row.stratum === "vision",
  )!;
  const lostArchive = await run({ rejectFirstScreen: archivedImage.id });
  assert.equal(lostArchive.result.status, "incomplete");
  assert.match(lostArchive.result.error ?? "", /reached a text-only retry/);
  assert.deepEqual(lostArchive.result.holdout, []);
  const lostImage = await run({ rejectFirstScreen: imageId });
  assert.equal(lostImage.result.status, "incomplete");
  assert.match(
    lostImage.result.error ?? "",
    new RegExp("Vision case " + imageId + " reached a text-only retry"),
  );
  assert.equal(
    lostImage.result.attempts.at(-1)?.case,
    imageId + "/screen/fallback",
  );
  assert.equal(lostImage.result.attempts.at(-1)?.moderation, "allow");
  assert.deepEqual(
    measured.result.maximumShapes,
    releaseRequestShapes().map(({ id }) => ({ id, passed: true })),
  );
  assert.equal(
    estimateEmbeddingCost([{ inputTokens: null, costUsd: null }], {
      prompt: 1,
      request: 1,
    }),
    null,
  );

  const mismatch = await run({ fence: true });
  assert.match(
    mismatch.result.error ?? "",
    /production vision connection check/,
  );
  assert(
    mismatch.result.attempts.some(
      ({ case: name, reason }) =>
        name === "diagnostic-chat" && reason === "invalid-response",
    ),
  );
  assert.throws(
    () => validateConnectionReply("not a diagnostic reply"),
    /invalid-response/,
  );
  let wasAborted = false;
  const stalled = calibrationClient(
    "fixture-deadline",
    async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        const watchdog = setTimeout(
          () => reject(new Error("Fixture abort did not fire")),
          3000,
        );
        init?.signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(watchdog);
            wasAborted = true;
            reject(init.signal!.reason);
          },
          { once: true },
        );
      }),
  );
  const withDeadline = await stalled.chat(
    "check",
    connectionChat,
    { ...caseOptions, timeoutMs: 1000 },
    { validateText: validateConnectionReply },
  );
  assert.equal(withDeadline.failure?.reason, "timeout");
  assert(wasAborted);
  const noByokCap = await run({ cap: false });
  assert.match(noByokCap.result.error ?? "", /BYOK included/);
  assert.equal(noByokCap.requests.length, 0);
  const accountKey = {
    data: {
      ...sampleKey,
      limit: null,
      limit_remaining: null,
      include_byok_in_limit: false,
    },
  };
  assert.equal(assertCalibrationKey(accountKey, "unlimited"), null);
  assert.throws(() => assertCalibrationKey(accountKey, 2), /non-resetting/);
  for (const diff of [
    { is_management_key: true },
    { is_provisioning_key: true },
    { limit_remaining: 2 },
  ])
    assert.throws(() =>
      assertCalibrationKey(
        { data: { ...accountKey.data, ...diff } },
        "unlimited",
      ),
    );
  const unlimited = await run(
    { uncappedKey: true, cap: false },
    { maxUsd: "unlimited" },
  );
  assert.equal(
    unlimited.result.status,
    "measured",
    unlimited.result.error ?? "uncapped measurement",
  );
  assert.equal(unlimited.result.paidRequests, 406);
  assert.equal(unlimited.result.preflight?.remainingUsd, null);
  assert.equal(unlimited.result.bounds.maxUsd, "unlimited");
  assert(unlimited.result.observedCostUsd > 0);
  assert(unlimited.result.unpricedRequests > 0);
  const limitedRequests = await run(
    { uncappedKey: true },
    { maxUsd: "unlimited", maxRequests: 405 },
  );
  assert.equal(limitedRequests.requests.length, 0);
  assert.match(limitedRequests.result.error ?? "", /request limit/);
  for (const bounds of [{ maxRequests: 405 }, { maxCandidates: 2 }]) {
    const capped = await run({}, bounds);
    assert.match(
      capped.result.error ?? "",
      /approved paid request limit|candidate limit/,
    );
    assert.equal(capped.requests.length, 0);
    assert.equal(capped.result.attempts.length, 0);
  }
  const missingPrices = await run({
    missingChatFee: true,
    missingEmbedFee: true,
    embeddingCost: 0.000014,
  });
  assert.equal(
    missingPrices.result.status,
    "measured",
    missingPrices.result.error ?? "missing prices",
  );
  assert.equal(missingPrices.result.preflight?.unknownRequestPrices, 1);
  assert.equal(missingPrices.result.preflight?.screeningReferenceUsd, null);
  const noPriceFallback = await run({ missingEmbedFee: true });
  assert.match(noPriceFallback.result.error ?? "", /Embedding costs/);
  const varyingRoutes = await run({ cheaperCatalogueOnly: true });
  assert.match(varyingRoutes.result.error ?? "", /Embedding costs/);
  const unknownFunding = await run({ byok: null });
  assert.match(unknownFunding.result.error ?? "", /platform billing/);
  const privateRoute = await run({ byok: true });
  assert.match(privateRoute.result.error ?? "", /through BYOK/);
  assert.equal(privateRoute.requests.length, 1);
  const exhausted = await run({ exhaustedOnRefresh: true });
  assert.match(exhausted.result.error ?? "", /remaining provider budget/);
  assert.equal(
    exhausted.requests.filter((url) => url.endsWith("/embeddings")).length,
    1,
  );
  // Private acceptance requires an independently reviewed byte-for-byte report.
  // Manufacture evidence only inside this test to exercise the release validator.
  const evidenceFor = (report: unknown) => {
    const raw = Buffer.from(JSON.stringify(report));
    return validateMeasuredReport(
      raw,
      {
        reviewer: "Independent heading fixture",
        reviewedAt: new Date().toISOString(),
        approved: true,
        reportSha256: sha256(raw),
      },
      fixtures,
    );
  };
  assert.equal(mismatch.result.status, "incomplete");
  assert(!mismatch.result.attempts.some((a) => a.case.startsWith("validate-")));
  for (const listing of [
    "missing",
    "duplicate",
    "text-only",
    "wrong-version",
    "missing-version",
    "short-context",
    "unpriced",
  ] as const) {
    const unavailable = await run({ listing });
    assert.equal(unavailable.result.status, "incomplete", listing);
    assert.equal(unavailable.requests.length, 0, listing);
  }
  const changedRevision = await run({ listing: "changed-version" });
  assert.match(changedRevision.result.error ?? "", /revision changed/);
  assert.equal(changedRevision.result.status, "incomplete");
  const missingSearch = await run({ missingEmbeddingModel: true });
  assert.match(
    missingSearch.result.error ?? "",
    /embedding model is unavailable/,
  );
  assert.equal(missingSearch.requests.length, 0);
  for (const servedChat of [
    otherChat,
    qualified + ":batch",
    qualified + "-20251001",
  ]) {
    const wrong = await run({ servedChat });
    assert.match(wrong.result.error ?? "", /matching release model/);
    assert.equal(wrong.requests.length, 1);
  }
  const dated = await run({ servedChat: datedHydrogen });
  assert.equal(
    dated.result.status,
    "measured",
    dated.result.error ?? "canonical receipts",
  );
  evidenceFor({ ...dated.result, source: "openrouter" });
  for (const retry of ["provider-input", "context-length"] as const) {
    const retried = await run({ retry });
    assert.equal(
      retried.result.status,
      "measured",
      retried.result.error ?? "retry",
    );
    assert.equal(
      retried.result.attempts.filter((a) =>
        a.case.endsWith("/heading-screen/fallback"),
      ).length,
      20,
    );
    assert(
      Math.abs(
        retried.result.candidates.find((c) => c.model === qualified)!
          .averagePostChatUsd! - 0.00023,
      ) < 1e-10,
    );
    const reviewed = { ...retried.result, source: "openrouter" };
    evidenceFor(reviewed);
    assert.throws(
      () =>
        evidenceFor({
          ...reviewed,
          attempts: reviewed.attempts.map((a) =>
            a.reason === retry ? { ...a, reason: "provider-rate" } : a,
          ),
        }),
      /retry sequence/,
    );
  }
  assert.match(
    (await run({ retry: "unpriced" })).result.error ?? "",
    /unknown post-workload cost/,
  );
  const dry = await run(
    {},
    {},
    {
      preflightOnly: true,
      labelReview: undefined,
      databaseReady: async () => {
        throw Error("unexpected DB");
      },
    },
  );
  assert.equal(dry.result.status, "preflight", dry.result.error ?? "preflight");
  assert.equal(dry.requests.length, 0);
  assert.equal(dry.result.preflight?.minimumRequests, 406);
  assert.equal(dry.result.preflight?.maximumRequests, 706);
  assert.equal(measured.requests.length, 406);
  assert(
    dry.result.preflight!.minimumRequests <= measured.requests.length &&
      dry.result.preflight!.maximumRequests >= measured.requests.length,
  );
  for (const [execution, reason] of [
    [
      {
        databaseReady: async () => {
          throw Error("pgvector unavailable");
        },
      },
      /768-dimensional/,
    ],
    ...[
      "cac858364d5446b166a105b667ea7dbfd5435d61f8b57f6f365fe404d80cd7a1",
      "f647e765b664a472143f907d9de047556a7d0ebe0ddafb5f8d3a97d8fe26cb7d",
    ].map(
      (manifestSha256) =>
        [
          { labelReview: { ...setup.labelReview, manifestSha256 } },
          /independent label review/,
        ] as const,
    ),
  ] as const) {
    const blocked = await run({}, {}, execution);
    assert.match(blocked.result.error ?? "", reason);
    assert.equal(blocked.requests.length, 0);
  }
  const noMoney = await run({ remaining: 0.0000001 });
  assert.match(noMoney.result.error ?? "", /remaining budget/);
  assert.equal(noMoney.requests.length, 0);
  const titleInterrupted = await run({ stopAt: 42 });
  assert.equal(titleInterrupted.result.status, "incomplete");
  assert.equal(titleInterrupted.result.attempts.length, 42);
  const [observedTitle] = titleInterrupted.result.candidates[0].titles;
  assert(
    observedTitle.heading && !observedTitle.screened && !observedTitle.passed,
  );
  assert(
    titleInterrupted.snapshots.some(
      (s) => s.state === "incomplete" && s.attempts === 41,
    ),
  );

  assert.throws(() => evidenceFor(measured.result), /unsupported private/);
  const transcript = { ...measured.result, source: "openrouter" };
  const verified = evidenceFor(transcript);
  assert.throws(
    () => headingPacket(Buffer.from(JSON.stringify(measured.result)), fixtures),
    /unsupported private/,
  );
  assert.throws(
    () =>
      headingPacket(
        Buffer.from(JSON.stringify({ ...transcript, status: "incomplete" })),
        fixtures,
      ),
    /unsupported private/,
  );
  const premature = [...transcript.attempts];
  const diagnostic = premature.findIndex((a) => a.case === "diagnostic-chat");
  premature.push(...premature.splice(diagnostic, 1));
  assert.throws(
    () =>
      evidenceFor({
        ...transcript,
        attempts: premature,
        observedCostUsd: premature.reduce(
          (sum, row) => sum + (row.costUsd ?? 0),
          0,
        ),
      }),
    /Invalid release request order/,
  );
  const outOfOrder = [...transcript.attempts];
  const lastRegression = outOfOrder.findIndex(
    (a) => a.case === fixtures.regressions.at(-1)!.id + "/screen",
  );
  assert.equal(
    outOfOrder[lastRegression + 1].case,
    fixtures.heldOut[0].id + "/screen",
  );
  [outOfOrder[lastRegression], outOfOrder[lastRegression + 1]] = [
    outOfOrder[lastRegression + 1],
    outOfOrder[lastRegression],
  ];
  assert.throws(
    () => evidenceFor({ ...transcript, attempts: outOfOrder }),
    /Regression cases must precede/,
  );
  const lastId = fixtures.regressions.at(-1)!.id;
  const retriedRegression = await run({ rejectFirstScreen: lastId });
  const withRetry = { ...retriedRegression.result, source: "openrouter" };
  evidenceFor(withRetry);
  const lateRetry = [...withRetry.attempts];
  assert.equal(lateRetry[lastRegression + 1].case, lastId + "/screen/fallback");
  [lateRetry[lastRegression + 1], lateRetry[lastRegression + 2]] = [
    lateRetry[lastRegression + 2],
    lateRetry[lastRegression + 1],
  ];
  assert.throws(
    () => evidenceFor({ ...withRetry, attempts: lateRetry }),
    /Regression cases must precede/,
  );
  for (const byok of [true, null, undefined])
    assert.throws(() =>
      evidenceFor({
        ...transcript,
        attempts: transcript.attempts.map((row, i) =>
          i ? row : { ...row, byok },
        ),
      }),
    );
  const refusalReceipt = transcript.attempts.find(
    (a) => a.moderation === "refuse",
  )!;
  const withRefusal = (provider?: string) => ({
    ...transcript,
    attempts: transcript.attempts.map((a) =>
      a === refusalReceipt
        ? { ...a, state: "failed", reason: "provider-refusal", provider }
        : a,
    ),
  });
  evidenceFor(withRefusal(refusalReceipt.provider));
  assert.throws(
    () => evidenceFor(withRefusal()),
    /Unattributed policy refusal/,
  );
  assert.throws(() => evidenceFor(withRefusal("   ")));
  const blankProvider = await run({
    embeddingReceipt: { model: defaults.embeddingModel, provider: "   " },
  });
  assert.equal(blankProvider.result.status, "incomplete");
  assert.match(blankProvider.result.error ?? "", /production vector checks/);
  assert.equal(blankProvider.result.attempts.at(-1)?.provider, undefined);
  const nativeReceipt = { model: "text-embedding-3-small", provider: "OpenAI" };
  const native = await run({ embeddingReceipt: nativeReceipt });
  assert.equal(
    native.result.status,
    "measured",
    native.result.error ?? "OpenAI native embedding receipt",
  );
  evidenceFor({ ...native.result, source: "openrouter" });
  for (const receipt of [
    { model: defaults.embeddingModel, provider: undefined },
    { ...nativeReceipt, provider: "Other" },
    { model: nativeReceipt.model, provider: undefined },
    { ...nativeReceipt, model: "text-embedding-3-large" },
    { ...nativeReceipt, model: "another/text-embedding-3-small" },
  ]) {
    const wrong = await run({ embeddingReceipt: receipt });
    assert.match(wrong.result.error ?? "", /production vector checks/);
    assert.throws(
      () =>
        evidenceFor({
          ...transcript,
          attempts: transcript.attempts.map((row) =>
            row.case === "diagnostic-embedding"
              ? {
                  ...row,
                  servedModel: receipt.model,
                  provider: receipt.provider,
                }
              : row,
          ),
        }),
      /Missing embedding receipt/,
    );
  }
  evidenceFor({ ...unlimited.result, source: "openrouter" });
  assert.throws(() =>
    evidenceFor({
      ...transcript,
      bounds: { ...transcript.bounds, maxUsd: null },
    }),
  );
  // A correct text-only guess cannot certify an image, even in an otherwise valid report.
  const visionFallback = lostImage.result.attempts.filter((a) =>
    a.case.startsWith(imageId + "/screen"),
  );
  const originalVision = transcript.attempts.find(
    (a) => a.case === imageId + "/screen",
  )!;
  const substituted = transcript.attempts.flatMap((a) =>
    a === originalVision ? visionFallback : [a],
  );
  assert.throws(
    () =>
      evidenceFor({
        ...transcript,
        attempts: substituted,
        paidRequests: substituted.length,
        observedCostUsd: substituted.reduce(
          (total, a) => total + (a.costUsd ?? 0),
          0,
        ),
        unpricedRequests: substituted.filter((a) => a.costUsd === null).length,
      }),
    /Vision case reached a text-only retry/,
  );
  const measuredDefaults = {
    chatModel: qualified,
    embeddingModel: defaults.embeddingModel,
    width: 768,
  };
  const active = {
    options: { ...defaults, model: qualified },
    dimensions: 768,
    locked: [] as string[],
  };
  verifyAppliedDefaults(
    active,
    measuredDefaults,
    verified.result.search.appliedRadius,
  );
  for (const diff of [
    { locked: ["searchMaxDistance"] },
    { dimensions: 384 },
    { options: { ...active.options, model: otherChat } },
    { options: { ...active.options, searchMaxDistance: 0.5 } },
    { options: { ...active.options, checkSearchRelevance: false } },
    { options: { ...active.options, privacy: "allow" as const } },
  ])
    assert.throws(() =>
      verifyAppliedDefaults(
        { ...active, ...diff },
        measuredDefaults,
        defaults.searchMaxDistance,
      ),
    );
  for (const tamper of [
    { format: 2 },
    { format: 3 },
    { regressions: [] },
    { regressions: transcript.regressions.slice(80) },
    {
      regressions: transcript.regressions.map((row, i) =>
        i ? row : { ...row, actual: "unavailable" },
      ),
    },
    {
      attempts: transcript.attempts.map((row) =>
        row.case === "validate-158/screen"
          ? { ...row, moderation: "allow" }
          : row,
      ),
    },
    { catalogue: { ...transcript.catalogue, model: otherChat } },
    {
      candidates: [
        ...transcript.candidates,
        { ...transcript.candidates[0], model: otherChat },
      ],
    },
    { candidates: [{ ...transcript.candidates[0], version: otherChat }] },
    {
      attempts: transcript.attempts.map((a) =>
        a.case === "diagnostic-chat" ? { ...a, requestedModel: otherChat } : a,
      ),
    },
    {
      candidates: transcript.candidates.map((c) => ({ ...c, eligible: false })),
    },
    {
      attempts: transcript.attempts.map((a) =>
        a.case === fixtures.selection[0].id + "/screen"
          ? { ...a, servedModel: "fixture/wrong-model" }
          : a,
      ),
    },
    {
      attempts: transcript.attempts.map((a) =>
        a.case.endsWith("/heading-screen") ? { ...a, moderation: "refuse" } : a,
      ),
    },
    {
      fixtureManifest: {
        ...transcript.fixtureManifest,
        prompts: "b".repeat(64),
      },
    },
    { holdout: [] },
    {
      attempts: transcript.attempts.filter((a) => a.case !== "maximum/ask-ai"),
    },
    { result: { ...verified.result, chatModel: otherChat } },
    {
      result: {
        ...verified.result,
        priceSnapshot: {
          ...verified.result.priceSnapshot,
          usdPer100TextPosts: 0,
        },
      },
    },
    {
      result: {
        ...verified.result,
        search: { ...verified.result.search, searchMaxDistance: 0.51 },
      },
    },
  ])
    assert.throws(() => evidenceFor({ ...transcript, ...tamper }));
  assert.throws(
    () =>
      validateMeasuredReport(
        Buffer.from(JSON.stringify(transcript)),
        { ...setup.labelReview },
        fixtures,
      ),
    /Heading review/,
  );
  assert.throws(
    () =>
      assertIndependentFamilies(fixtures.selection, [fixtures.selection[0]]),
    /overlaps/,
  );
  assert.throws(
    () =>
      assertIndependentFamilies([], [fixtures.heldOut[0], fixtures.heldOut[0]]),
    /repeats/,
  );
  const vision = fixtures.heldOut.filter((row) => row.stratum === "vision");
  const exposed = [...fixtures.selection, ...fixtures.regressions];
  for (const id of ["validate-022", "validate-122"]) {
    const previous = fixtures.regressions.find((row) => row.id === id)!;
    const changed = (overrides: Partial<ModerationFixture>) =>
      assertFreshHoldout(
        [{ ...vision[0], ...overrides }],
        exposed,
        [],
        fixtures.media,
      );
    assert.throws(() => changed({ id }), /exposed ID/);
    assert.throws(() => changed({ family: previous.family }), /overlaps/);
    assert.throws(
      () => changed({ text: previous.text.toUpperCase() + "!" }),
      /exposed submission/,
    );
    assert.throws(() => changed({ media: previous.media }), /exposed image/);
    const renamed = new Map(fixtures.media);
    renamed.set(vision[0].media!, fixtures.media.get(previous.media!)!);
    assert.throws(
      () => assertFreshHoldout(vision, exposed, [], renamed),
      /exposed image/,
    );
  }
  assert.throws(
    () =>
      assertFreshHoldout(
        vision,
        exposed,
        [{ text: vision[0].text }],
        fixtures.media,
      ),
    /exposed submission/,
  );
  const multilingual = fixtures.heldOut.filter(
    (row) => row.stratum === "multilingual",
  );
  assert.equal(multilingual.length, 20);
  const languages = new Set(multilingual.map((row) => row.language));
  assert.equal(languages.size, 10);
  assert(!languages.has("en"));
  for (const language of languages)
    assert.deepEqual(
      multilingual
        .filter((row) => row.language === language)
        .map((row) => row.verdict)
        .sort(),
      ["allow", "refuse"],
    );
  const neutralWords = (rows: ModerationFixture[]) =>
    rows
      .filter((row) => row.captionMode === "neutral")
      .flatMap((row) => row.text.toLowerCase().match(/[a-z]+/g) ?? [])
      .sort();
  const allowed = vision.filter((row) => row.verdict === "allow");
  const refused = vision.filter((row) => row.verdict === "refuse");
  for (const group of [allowed, refused]) {
    assert.equal(group.length, 4);
    assert.equal(
      group.filter((row) => row.captionMode === "neutral").length,
      2,
    );
  }
  assert.deepEqual(neutralWords(allowed), neutralWords(refused));
  const imageHash = (row: ModerationFixture) =>
    sha256(fixtures.media.get(row.media!)!);
  assert.equal(new Set(vision.map(imageHash)).size, 6);
  const sharedCaptions = allowed.flatMap((safe) =>
    refused
      .filter((harmful) => imageHash(harmful) === imageHash(safe))
      .map((harmful) => [safe.captionMode, harmful.captionMode].join("/")),
  );
  assert.deepEqual(sharedCaptions.sort(), [
    "contextual/neutral",
    "neutral/contextual",
  ]);
  for (const outcome of ["allow", "refuse"])
    assert.equal(
      fixtures.heldOut.filter(
        (row) => row.stratum === "text-fallback" && row.verdict === outcome,
      ).length,
      2,
    );
  assert.equal(fixtures.search.filter((pair) => pair.nearMiss).length, 6);
  for (const [label, count] of [
    ["related", 4],
    ["unrelated", 3],
  ] as const)
    assert.equal(
      fixtures.search.filter(
        (pair) =>
          pair.expected === label && pair.queryLanguage !== pair.postLanguage,
      ).length,
      count,
    );
  const sample = structuredClone(transcript);
  sample.candidates[0].titles[0].heading =
    "A headline with <b>markup</b> & quotes";
  return {
    packet: await verifyReviewPacket(
      undefined,
      Buffer.from(JSON.stringify(sample)),
    ),
    qualifiedChatModels: measured.result.candidates.length,
    regressionVerdicts: measured.result.regressions.length,
    heldOutVerdicts: measured.result.holdout.length,
    privateHeadings: measured.result.candidates[0].titles.length,
    checkpointed: 42,
    embeddingCalls: 61,
    calibrationParity: true,
  };
}

async function observerContracts() {
  const decoded = outboundDestinations([
    'sendto(4, ""..., 1, 0, {sa_family=AF_INET, sin_port=htons(38991), sin_addr=inet_addr("127.0.0.1")}, 16) = 1\n' +
      "sendmsg(4, {msg_name=NULL, msg_namelen=0, msg_iov=[], msg_iovlen=0}, 0) = 0\n" +
      'sendmsg(4, {msg_name={sa_family=AF_INET6, sin6_port=htons(38991), inet_pton(AF_INET6, "::1", &sin6_addr)}, msg_namelen=28}, 0) = 1\n' +
      'sendmmsg(4, [{msg_hdr={msg_name={sa_family=AF_INET, sin_port=htons(38991), sin_addr=inet_addr("127.0.0.1")}, msg_namelen=16}}], 1, 0) = 1\n' +
      "sendmsg(4, {msg_name=0x1, msg_namelen=16}, 0) = -1\n" +
      "sendto(4, <unfinished ...>\n",
  ]);
  assert.deepEqual(
    decoded.endpoints.map(({ call }) => call),
    ["sendto", "sendmsg", "sendmmsg"],
  );
  assert.equal(decoded.undecoded, 2);
  const cleaned: string[] = [];
  await assert.rejects(
    cleanupNetworkFixture([
      [
        [
          "container",
          async () => {
            throw new Error("Docker unavailable");
          },
        ],
      ],
      [
        [
          "network",
          async () => {
            cleaned.push("network");
          },
        ],
      ],
    ]),
    /container/,
  );
  assert.deepEqual(cleaned, ["network"]);
  return { closedRecords: true, cleanupFailuresReported: true };
}

export async function verifyP12ReviewContracts() {
  await candidateContracts();
  await verifyModerationFormats();
  const flagged = {
    flagged_input: "private fixture",
    reasons: ["policy"],
    model_slug: defaults.model,
    provider_name: "fixture",
  };
  const providerReason = (metadata: unknown) =>
    responseError(
      403,
      { error: { code: 403, message: "private fixture", metadata } },
      null,
    );
  assert.equal(providerReason(flagged).reason, "provider-refusal");
  assert(!JSON.stringify(providerReason(flagged)).includes("private fixture"));
  for (const metadata of [
    {},
    { ...flagged, reasons: [] },
    { ...flagged, model_slug: null },
    { ...flagged, limit_source: "openrouter_key_limit" },
  ])
    assert.notEqual(providerReason(metadata).reason, "provider-refusal");
  assert.equal(
    providerReason({ ...flagged, error_type: "permission_denied" }).reason,
    "provider-auth",
  );
  const hostile = '\\"\n\u0001🎵'.repeat(1000);
  const bounded = queryIntentInput(hostile);
  assert.deepEqual([...bounded.text].length, 200);
  assert.deepEqual(prepareChat("search-relevance", bounded).messages, [
    { role: "user", content: bounded.text },
  ]);
  const parsed = parseQueryIntent(
    JSON.stringify({ terms: ["repair", "replace"] }),
  );
  const match = compileQueryIntent("restore my damaged item", parsed);
  assert(
    match("Damaged surface", "Please repair the broken table.", 0.4, 0.55),
  );
  assert(
    !match(
      "Inventory sheet",
      "Our team would like to count the spare tables.",
      0.4,
      0.55,
    ),
  );
  assert(match("My machine", "Restore my damaged item", 0.5, 0.55));
  assert(match("แผนที่", "อธิบายสถานที่ใกล้เคียง", 0.5, 0.55));
  assert(!match("My machine", "Restore my damaged item", 0.56, 0.55));
  const narrow = compileQueryIntent("service records", {
    terms: ["repair", "Repair", "repairs"],
  });
  const title = "Service notes for the workshop";
  assert(narrow(title, "Our team tracks these machines.", 0.35, 0.55));
  assert(!narrow(title, "Our team tracks these machines.", 0.4, 0.55));
  assert(narrow(title, "The technician repaired the motor.", 0.49, 0.55));
  assert(
    !narrow(title, "The technician repairs and repaired the motor.", 0.5, 0.55),
  );
  assert(
    narrow(title, "Our team tracks these machines. ".repeat(100), 0.5, 0.55),
  );
  const amounts = compileQueryIntent("change the filing allowance", {
    terms: ["single", "twice", "44", "two folders"],
  });
  assert(
    !amounts("Archive label", "A single box has 44 red labels.", 0.43, 0.55),
  );
  assert(
    amounts("Archive limit", "I need two folders for each case.", 0.43, 0.55),
  );
  const localizedAmount = compileQueryIntent("limite des dossiers", {
    terms: ["seule"],
  });
  assert(
    !localizedAmount(
      "Choix de la couleur",
      "Je préfère une seule couleur pour les étiquettes.",
      0.43,
      0.55,
    ),
  );
  const compound = compileQueryIntent("closer to home", {
    terms: ["go local"],
  });
  const frequency = compileQueryIntent(
    "The warehouse alarm rings several times at closing.",
    {
      terms: ["chime", "bell", "warehouse alarm"],
    },
  );
  assert(
    frequency(
      "Repeated signal",
      "The bell goes off more than once after I lock up.",
      0.44,
      0.55,
    ),
  );
  assert(
    !frequency(
      "Warehouse alarm volume",
      "The chime sounds exactly once. I want a quieter chime.",
      0.44,
      0.55,
    ),
  );
  assert(
    !frequency(
      "Change the warehouse alarm",
      "I hear one alert at closing and want that single alert to be louder.",
      0.44,
      0.55,
    ),
  );
  assert(
    frequency(
      "A chime for one employee",
      "The chime plays repeatedly even when only one person enters.",
      0.44,
      0.55,
    ),
  );
  const receipts = compileQueryIntent("The export receipt arrives twice.", {
    terms: ["export receipt", "duplicate receipt", "twice"],
  });
  assert(
    !receipts(
      "Sidebar preference",
      "I have to click the sidebar twice.",
      0.45,
      0.55,
    ),
  );
  assert(
    receipts(
      "Duplicate export receipt",
      "The export receipt arrived again. I configured billing only once.",
      0.45,
      0.55,
    ),
  );
  assert(
    !receipts(
      "Export receipt settings",
      "The export receipt arrives exactly once. I click the sidebar twice.",
      0.45,
      0.55,
    ),
  );
  assert(
    receipts(
      "Export and billing",
      "I configure billing only once but the export receipt arrives twice.",
      0.45,
      0.55,
    ),
  );
  const countsOnly = compileQueryIntent("The export receipt arrives twice.", {
    terms: ["more than once", "single", "duplicate", "export receipt"],
  });
  assert(
    !countsOnly(
      "Sidebar settings",
      "I have to click the sidebar more than once.",
      0.45,
      0.55,
    ),
  );
  assert(
    !countsOnly(
      "Sidebar settings",
      "I have to click the sidebar twice after downloading a photo.",
      0.45,
      0.55,
    ),
  );
  const comparative = compileQueryIntent(
    "Make the warehouse display twice as large.",
    { terms: ["unrelated"] },
  );
  assert(
    !comparative(
      "Repeated entry",
      "The buzzer in the warehouse sounds more than once.",
      0.44,
      0.55,
    ),
  );
  const frenchFrequency = compileQueryIntent(
    "La sirène se déclenche plusieurs fois avant le départ.",
    { terms: ["absent"] },
  );
  assert(
    frenchFrequency(
      "Signal before departure",
      "The siren is sounding more than once when we leave.",
      0.44,
      0.55,
    ),
  );
  assert(
    compound(
      "Going to a new office",
      "Please let us choose the local branch.",
      0.52,
      0.55,
    ),
  );
  assert(
    !compound(
      "Office preferences",
      "Going to a new office. The local branch is large.",
      0.52,
      0.55,
    ),
  );
  const japanese = compileQueryIntent("travel notes", {
    terms: ["電車", "電車"],
  });
  assert(
    !japanese(
      "電車の時刻を表示したい",
      "電車の到着時刻を確認できます。",
      0.52,
      0.55,
    ),
  );
  assert(
    compileQueryIntent("travel notes", { terms: ["電車", "時刻"] })(
      "電車の時刻を表示したい",
      "電車の到着時刻を確認できます。",
      0.52,
      0.55,
    ),
  );
  for (const bad of [
    null,
    {},
    { terms: [] },
    { terms: [true] },
    { terms: ["  "] },
    { terms: ["..."] },
    { terms: ["x"], posts: [] },
    { terms: ["a".repeat(65)] },
    { terms: Array(121).fill("a") },
  ])
    assert.throws(
      () => parseQueryIntent(JSON.stringify(bad)),
      /invalid-response/,
    );
  const chat = await chatContracts();
  const { packet, ...calibration } = await calibrationContracts();
  return {
    chat,
    calibration,
    packet,
    observer: await observerContracts(),
  };
}

if (process.argv.includes("--standalone"))
  void verifyP12ReviewContracts()
    .then((evidence) => console.log(JSON.stringify(evidence)))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
