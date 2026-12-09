import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import type { Page, Response } from "playwright";
import { releaseFixtures } from "../ai-release-fixtures";
import { calibrationWidth } from "../ai-calibration-search";
import { compileQueryIntent } from "../../lib/search/query-intent";
import { defaults } from "../../lib/llm/defaults";
import manifest from "./fixtures/signed-search-replay.json";
import { eventually } from "./run";

type Surface = "board" | "activity";
const digest = (data: Buffer) =>
  createHash("sha256").update(data).digest("hex");
// The sanitized corpus is synthetic public test data. These are its observed
// 768-dimensional vectors in PostgreSQL float precision and the two independent
// query-only plan replies captured on the signed board run.
export async function frozenSearchPairs(
  search: Awaited<ReturnType<typeof releaseFixtures>>["search"],
) {
  const corpus = (
    await readFile("scripts/fixtures/search-corpus.json", "utf8")
  ).replaceAll("\r\n", "\n");
  assert.equal(digest(Buffer.from(corpus)), manifest.corpusSha256);
  const vectors = gunzipSync(
    await readFile("scripts/e2e/fixtures/signed-search-vectors.f32.gz"),
  );
  assert.equal(digest(vectors), manifest.vectorsSha256);
  assert.equal(vectors.length, search.length * 2 * calibrationWidth * 4);
  assert.deepEqual(
    manifest.pairs.map((row) => row.id),
    search.map((row) => row.id),
  );
  const vector = (n: number) =>
    Array.from({ length: calibrationWidth }, (_, i) =>
      vectors.readFloatLE((n * calibrationWidth + i) * 4),
    );
  const signed = search.map((pair, i) => {
    const row = manifest.pairs[i];
    for (const terms of [row.board, row.activity]) {
      const match = terms
        ? compileQueryIntent(pair.query, { terms })(
            pair.title,
            pair.post,
            row.distance,
            defaults.searchMaxDistance,
          )
        : row.distance <= defaults.searchMaxDistance;
      assert.equal(match, pair.expected === "related", pair.id);
    }
    return {
      ...pair,
      ...row,
      queryVector: vector(i * 2),
      document: vector(i * 2 + 1),
    };
  });
  const terms = [
    "export receipt",
    "duplicate receipt",
    "twice",
    "more than once",
  ];
  const controls = [
    {
      query: "The export receipt arrives twice.",
      title: "Sidebar preference",
      post: "I have to click the sidebar more than once.",
      expected: "unrelated",
    },
    {
      query: "My export receipt shows up twice.",
      title: "Duplicate export receipt",
      post: "The export receipt arrived again. I configured billing only once.",
      expected: "related",
    },
    {
      query: "Why do export receipts arrive twice?",
      title: "Export receipt settings",
      post: "The export receipt arrives exactly once. I click the sidebar twice.",
      expected: "unrelated",
    },
    {
      query: "An export receipt was delivered twice.",
      title: "Export and billing",
      post: "I configure billing only once but the export receipt arrives twice.",
      expected: "related",
    },
  ] as const;
  return [
    ...signed,
    ...controls.map((c, i) => {
      const queryVector = Array<number>(calibrationWidth).fill(0);
      const document = [...queryVector];
      queryVector[2 * i] = 1;
      document[2 * i] = 0.55;
      document[2 * i + 1] = Math.sqrt(1 - 0.55 ** 2);
      assert.equal(
        compileQueryIntent(c.query, { terms })(
          c.title,
          c.post,
          0.45,
          defaults.searchMaxDistance,
        ),
        c.expected === "related",
      );
      return {
        ...search[0],
        ...c,
        id: "event-control-" + i,
        distance: 0.45,
        board: terms,
        activity: terms,
        queryVector,
        document,
      };
    }),
  ];
}
type Rows = {
  search: { mode: string; status: string };
  items?: { id: string }[];
  feedbackPosts?: { id: string }[];
  nextCursor?: unknown;
};
async function readSearch(response: Response, method: string, query: string) {
  const req = response.request();
  if (req.method() !== "POST") return;
  const index = new URL(response.url()).pathname
    .split("/")
    .at(-1)!
    .split(",")
    .indexOf(method);
  if (index < 0) return;
  const body = req.postDataJSON();
  const input = (body?.[index] ?? body)?.json;
  if (input?.searchValue !== query || input.cursor || input.searchCursor)
    return;
  const reply = await response.json();
  const value = (Array.isArray(reply) ? reply[index] : reply)?.result?.data
    ?.json as Rows | undefined;
  if (value?.search.status !== "pending") return { input, value };
}

export async function renderedSearchReplay(
  admin: Page,
  base: string,
  entries: Awaited<ReturnType<typeof frozenSearchPairs>>,
  ids: string[],
  activate: (surface: Surface) => Promise<void>,
  wire: () => Promise<string[]>,
) {
  const guest = await admin
    .context()
    .browser()!
    .newPage({ viewport: { width: 1440, height: 950 } });
  const outcomes = [];
  try {
    assert(
      !(await guest.context().cookies(base)).some((c) =>
        c.name.includes("session_token"),
      ),
    );
    for (const surface of ["board", "activity"] as const) {
      const board = surface === "board",
        view = board ? guest : admin;
      const method = board ? "getFeedbackPosts" : "getActivityFeed";
      await view.goto(board ? base : base + "/admin/activity");
      const field = board
        ? view.getByPlaceholder("Search...").first()
        : view.getByRole("textbox", { name: "Search activity feed" });
      await field.waitFor();
      await activate(surface);
      const start = (await wire()).length;
      const expectedCalls: string[] = [];
      for (const [i, pair] of entries.entries()) {
        const [response] = await Promise.all([
          view.waitForResponse(
            async (r) => !!(await readSearch(r, method, pair.query)),
          ),
          field.fill(pair.query),
        ]);
        const result = await readSearch(response, method, pair.query);
        assert(
          result?.input.capability && result.value,
          pair.id + " " + surface,
        );
        const { value, input } = result;
        assert.equal(value.search.status, "ready");
        assert.equal(value.search.mode, "semantic");
        assert(!value.nextCursor);
        const returned = (value.items ?? value.feedbackPosts)!.map((r) => r.id);
        assert.equal(
          returned.includes(ids[i]),
          pair.expected === "related",
          surface + " " + pair.id,
        );
        const fixtures = entries.map((entry, j) => ({
          id: ids[j],
          title: entry.title,
        }));
        const shown = ids.filter((id) => returned.includes(id)).sort();
        await view
          .getByRole("status")
          .filter({ hasText: "Approximate matches and exact matches" })
          .first()
          .waitFor();
        await eventually(
          () =>
            view.evaluate(
              ({ fixtures, board }) => {
                const visible = Array.from(
                  document.querySelectorAll(board ? "[data-post-id]" : "h3"),
                ).filter((el) => el.getClientRects().length);
                const seen = new Set(
                  visible.map((el) =>
                    board
                      ? el.getAttribute("data-post-id")
                      : el.textContent?.trim(),
                  ),
                );
                return fixtures
                  .filter((p) => seen.has(board ? p.id : p.title))
                  .map((p) => p.id)
                  .sort();
              },
              { fixtures, board },
            ),
          (actual) => JSON.stringify(actual) === JSON.stringify(shown),
          15000,
        );
        const callsBeforeReplay = await wire();
        expectedCalls.push(surface + " " + pair.id + " embedding");
        if (pair[surface])
          expectedCalls.push(surface + " " + pair.id + " intent");
        assert.deepEqual(
          callsBeforeReplay.slice(start),
          expectedCalls,
          method + " outbound contract " + pair.id,
        );
        const replay = await view.request.post(base + "/api/trpc/" + method, {
          headers: { origin: base },
          data: { json: input },
        });
        assert.equal(replay.status(), 200);
        const saved = (await replay.json()).result.data.json as Rows;
        assert.deepEqual(saved.search, value.search);
        assert.deepEqual(
          (saved.items ?? saved.feedbackPosts)!.map((r) => r.id),
          returned,
        );
        assert.deepEqual(
          await wire(),
          callsBeforeReplay,
          method + " replay " + pair.id,
        );
        outcomes.push({ surface, id: pair.id, matched: pair.expected });
      }
    }
  } finally {
    await guest.close();
  }
  return outcomes;
}
