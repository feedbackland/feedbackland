import assert from "node:assert/strict";
import { sql } from "kysely";
import { db } from "../../db/db";
import type { Actor } from "../../lib/auth/authorization";
import {
  beginCheck,
  configuration,
  saveCheck,
  saveConfiguration,
} from "../../lib/llm/settings-store";
import { indexSnapshot } from "../../lib/llm/search-index";
import { probeIndex, usableIndex } from "../../lib/llm/embeddings";
import { searchPage } from "../../lib/search/sessions";
import { relevancePrompt } from "../../lib/search/relevance";
import { chat, type mockOpenRouter } from "../mock-llm";
import { searchTicket } from "./search-ticket";

export async function verifySearchRelevance(
  mock: Awaited<ReturnType<typeof mockOpenRouter>>,
  admin: Actor,
) {
  const normal = mock.handler;
  const original = (await configuration()).options;
  const enable = async (enabled: boolean, model = original.model) => {
    await saveConfiguration(admin, await configuration(), {
      options: { checkSearchRelevance: enabled, model },
    });
    const index = await indexSnapshot(false);
    await probeIndex(index);
    assert(usableIndex(index));
  };
  const input = {
    surface: "board" as const,
    filters: { status: "planned" as const, orderBy: "newest" as const },
    userId: null,
    text: "Relevance",
    limit: 1,
    capability: searchTicket(),
  };
  const requests: {
    query: string;
    posts: { n: number; title: string; body: string }[];
  }[] = [];
  let answer = '{"matches":[]}';
  let intercept: (() => Promise<void>) | undefined;
  mock.handler = async (wire) => {
    if (wire.url !== "/api/v1/chat/completions") return normal(wire);
    const messages = wire.body.messages as { role: string; content: string }[];
    assert.equal(messages[0].content, relevancePrompt);
    requests.push(JSON.parse(messages[1].content));
    if (intercept) await intercept();
    chat(wire.response, 0.001, "stop", answer);
  };
  const ledger = async () =>
    Number(
      (
        await db
          .selectFrom("llm_usage")
          .select((eb) => eb.fn.sum("calls").as("n"))
          .where("feature", "=", "search-relevance")
          .executeTakeFirstOrThrow()
      ).n,
    );
  try {
    await sql`insert into feedback(title,description,"plainText",status,"moderationState",embedding)
      select t,'private markup',t,s::feedback_status,m,array_fill(1::real,array[768])::vector from (values
      ('Screened entry','planned','screened'),('Unscreened entry','planned','unscreened'),
      ('Text screened only','planned','screened-text'),('Screening disabled','planned','disabled'),
      ('Outside filter','done','screened')) f(t,s,m)`.execute(db);
    await sql`insert into feedback(title,description,"plainText",status,"moderationState","embeddingSkipped")
      values('Relevance exact tail','tail','tail','planned','screened',true)`.execute(
      db,
    );
    await sql`insert into comment("postId",content,"plainText","moderationState",embedding)
      select id,'Comment stays local','Comment stays local','screened',array_fill(1::real,array[768])::vector
      from feedback where title='Screened entry'`.execute(db);
    const start = await ledger();
    assert.equal(original.checkSearchRelevance, false);
    const ordinary = await searchPage(input);
    assert.equal(ordinary.search.total, 5);
    assert.equal(requests.length, 0);
    await enable(true);
    const filtered = { ...input, capability: searchTicket() };
    const entered = Promise.withResolvers<void>(),
      finish = Promise.withResolvers<void>();
    intercept = async () => {
      entered.resolve();
      await finish.promise;
    };
    const current = searchPage(filtered);
    try {
      await Promise.race([
        entered.promise,
        current.then(() => assert.fail("Missing relevance call")),
      ]);
      assert.equal((await searchPage(filtered)).search.status, "pending");
    } finally {
      finish.resolve();
    }
    const page = await current;
    intercept = undefined;
    assert.equal(page.search.total, 4);
    assert.deepEqual(requests, [
      {
        query: "Relevance",
        posts: [{ n: 1, title: "Screened entry", body: "Screened entry" }],
      },
    ]);
    assert(page.nextCursor);
    await searchPage({ ...filtered, cursor: page.nextCursor });
    await searchPage(filtered);
    assert.equal(await ledger(), start + 1);

    answer = '{"matches":[2]}';
    const fallback = await searchPage({ ...input, capability: searchTicket() });
    assert.equal(fallback.search.total, 5);
    assert.equal(await ledger(), start + 2);
    answer = '{"matches":[]}';
    intercept = async () => {
      await db
        .updateTable("feedback")
        .set({
          revision: sql`revision+1`,
          plainText: "Updated while the model was busy",
        })
        .where("title", "=", "Screened entry")
        .execute();
    };
    assert.equal(
      (await searchPage({ ...input, capability: searchTicket() })).search.total,
      5,
    );
    intercept = undefined;
    assert.equal(await ledger(), start + 3);
    const activity = {
      ...input,
      surface: "activity" as const,
      userId: admin.userId,
      actor: admin,
      filters: { ...input.filters, status: null },
    };
    await assert.rejects(
      searchPage({
        ...activity,
        actor: { userId: "another" },
        capability: searchTicket(),
      }),
      { code: "FORBIDDEN" },
    );
    await searchPage({ ...activity, capability: searchTicket() });
    const sent = requests.at(-1)!.posts;
    assert.deepEqual(sent.map((row) => row.title).sort(), [
      "Outside filter",
      "Screened entry",
    ]);
    assert.equal(await ledger(), start + 4);
    const excluded = await searchPage({
      ...activity,
      filters: { ...activity.filters, unscreenedOnly: true },
      capability: searchTicket(),
    });
    assert.equal(excluded.search.total, 2);
    assert.equal(await ledger(), start + 4);
    await sql`insert into feedback(title,description,"plainText",status,"moderationState",embedding)
      select 'Additional '||n,'body','body','done','screened',array_fill(1::real,array[768])::vector
      from generate_series(1,24)n`.execute(db);
    assert.equal(
      (
        await searchPage({
          ...input,
          filters: { ...input.filters, status: "done" },
          capability: searchTicket(),
        })
      ).search.total,
      5,
    );
    assert.equal(requests.at(-1)!.posts.length, 20);
    assert.equal(await ledger(), start + 5);
    await enable(true, "fixture/other-model");
    assert.equal(
      (await searchPage({ ...input, capability: searchTicket() })).search.total,
      5,
    );
    assert.equal(await ledger(), start + 5);
  } finally {
    mock.handler = normal;
    await db.deleteFrom("feedback").execute();
    await enable(false);
    const saved = await db
      .selectFrom("ai_settings")
      .select("options")
      .where("id", "=", 1)
      .executeTakeFirstOrThrow();
    assert(!Object.hasOwn(saved.options as object, "checkSearchRelevance"));
    // The alternate model invalidated the previous chat check. Restore fixture
    // readiness without consuming the administrator's manual diagnostic quota.
    const ticket = await beginCheck(await configuration());
    assert(
      await saveCheck(ticket, {
        key: "valid",
        chat: "passed",
        search: "passed",
      }),
    );
  }
}
