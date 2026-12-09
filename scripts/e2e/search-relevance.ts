import assert from "node:assert/strict";
import { sql } from "kysely";
import { db } from "../../db/db";
import { up as migrateQuerySearch } from "../../db/migrations/0008_query_search";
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
import { queryIntentPrompt } from "../../lib/search/query-intent";
import { probeText } from "../../lib/ai-request-limits";
import { chat, type mockOpenRouter } from "../mock-llm";
import { searchTicket } from "./search-ticket";

export async function verifySearchRelevance(
  mock: Awaited<ReturnType<typeof mockOpenRouter>>,
  admin: Actor,
) {
  await db.transaction().execute(async (trx) => {
    await sql`create temporary table ai_settings(id int primary key, options jsonb) on commit drop`.execute(
      trx,
    );
    await sql`insert into ai_settings values
      (1,'{"dailyCallLimit":6000}'), (2,'{"dailyCallLimit":6000,"checkSearchRelevance":true}'),
      (3,'{"checkSearchRelevance":false}')`.execute(trx);
    await migrateQuerySearch(trx);
    const migrated =
      await sql`select id, options, "querySearchEnabled" from ai_settings order by id`.execute(
        trx,
      );
    assert.deepEqual(migrated.rows, [
      { id: 1, options: { dailyCallLimit: 6000 }, querySearchEnabled: null },
      { id: 2, options: { dailyCallLimit: 6000 }, querySearchEnabled: true },
      { id: 3, options: {}, querySearchEnabled: false },
    ]);
  });
  await assert.rejects(
    sql`update ai_settings set options=options || '{"checkSearchRelevance":true}'::jsonb where id=1`.execute(
      db,
    ),
    { code: "23514" },
  );
  const normal = mock.handler;
  const original = (await configuration()).options;
  const configure = async (enabled: boolean, model = original.model) => {
    await saveConfiguration(admin, await configuration(), {
      options: { checkSearchRelevance: enabled, model },
    });
    const index = await indexSnapshot(false);
    await probeIndex(index);
    assert(usableIndex(index));
  };
  const request = {
    surface: "board" as const,
    filters: { status: "planned" as const, orderBy: "newest" as const },
    userId: null,
    text: "Renew the cover please",
    limit: 1,
    capability: searchTicket(),
  };
  const requests: string[] = [];
  let embeddings = 0;
  const valid = JSON.stringify({ terms: ["replace"] });
  let answer = valid;
  let intercept: (() => Promise<void>) | undefined;
  mock.handler = async (wire) => {
    if (
      wire.url === "/api/v1/embeddings" &&
      JSON.stringify(wire.body.input) !== JSON.stringify([probeText])
    ) {
      assert.deepEqual(wire.body.input, [request.text]);
      embeddings++;
    }
    if (wire.url !== "/api/v1/chat/completions") return normal(wire);
    assert.deepEqual(wire.body.messages, [
      { role: "system", content: queryIntentPrompt },
      { role: "user", content: request.text },
    ]);
    assert.equal(wire.body.temperature, 0);
    requests.push(request.text);
    if (intercept) await intercept();
    chat(wire.response, 0.001, "stop", answer);
  };
  try {
    const v =
      "[" +
      [...Array<number>(258).fill(1), ...Array<number>(510).fill(0)].join(",") +
      "]";
    await sql`insert into feedback(title,description,"plainText",status,"moderationState",embedding)
      select t,'Local rich markup',t,s::feedback_status,m,${v}::vector from (values
      ('Please replace the worn cover','planned','screened'),('Choose a cover color','planned','screened'),
      ('Please replace the damaged cover','planned','unscreened'),('Please replace this cover tomorrow','done','screened')
      ) f(t,s,m)`.execute(db);
    await sql`insert into feedback(title,description,"plainText",status,"moderationState","embeddingSkipped")
      values('Renew the cover please exact tail','tail','tail','planned','screened',true)`.execute(
      db,
    );
    await sql`insert into comment("postId",content,"plainText","moderationState",embedding)
      select id,'Private raw markup','I would like to replace it','screened',${v}::vector from feedback where title='Choose a cover color'`.execute(
      db,
    );
    assert.equal(original.checkSearchRelevance, true);
    const entered = Promise.withResolvers<void>(),
      finish = Promise.withResolvers<void>();
    intercept = async () => {
      entered.resolve();
      await finish.promise;
    };
    const pending = searchPage(request);
    try {
      await Promise.race([
        entered.promise,
        pending.then(() => assert.fail("Missing query refinement")),
      ]);
      assert.equal((await searchPage(request)).search.status, "pending");
    } finally {
      finish.resolve();
    }
    const first = await pending;
    intercept = undefined;
    assert.equal(first.search.total, 3);
    assert(first.nextCursor);
    await searchPage({ ...request, cursor: first.nextCursor });
    await searchPage(request);
    assert.equal(requests.length, 1);
    assert.equal(embeddings, 1);
    const activity = {
      ...request,
      surface: "activity" as const,
      actor: admin,
      userId: admin.userId,
      filters: { ...request.filters, status: null },
    };
    await assert.rejects(
      searchPage({
        ...activity,
        actor: { userId: "another" },
        capability: searchTicket(),
      }),
      { code: "FORBIDDEN" },
    );
    assert.equal(requests.length, 1);
    assert.equal(
      (await searchPage({ ...activity, capability: searchTicket() })).search
        .total,
      5,
    );
    assert.equal(requests.length, 2);
    answer = '{"languages":[]}';
    assert.equal(
      (await searchPage({ ...request, capability: searchTicket() })).search
        .total,
      4,
    );
    answer = valid;
    intercept = async () => {
      await db
        .updateTable("feedback")
        .set({
          revision: sql`revision+1`,
          plainText: "Please replace the material",
        })
        .where("title", "=", "Choose a cover color")
        .execute();
    };
    assert.equal(
      (await searchPage({ ...request, capability: searchTicket() })).search
        .total,
      4,
    );
    intercept = undefined;
    await sql`insert into feedback(title,description,"plainText",status,"moderationState",embedding)
      select 'Workshop note '||n,'private markup','Please inspect the wooden table','done','screened',${v}::vector
      from generate_series(1,28)n`.execute(db);
    const previous = requests.length;
    const beyondFirstPage = await searchPage({
      ...request,
      filters: { ...request.filters, status: "done" },
      capability: searchTicket(),
    });
    assert.equal(beyondFirstPage.search.total, 1);
    assert.equal(requests.length, previous + 1);
    const calls = requests.length;
    await configure(false);
    assert.equal((await configuration()).options.checkSearchRelevance, false);
    const row = await db
      .selectFrom("ai_settings")
      .select(["options", "querySearchEnabled"])
      .executeTakeFirstOrThrow();
    assert.equal(row.querySearchEnabled, false);
    assert(!Object.hasOwn(row.options as object, "checkSearchRelevance"));
    await searchPage({ ...request, capability: searchTicket() });
    await configure(true, "fixture/other-model");
    await searchPage({ ...request, capability: searchTicket() });
    assert.equal(requests.length, calls);
  } finally {
    mock.handler = normal;
    await db.deleteFrom("feedback").execute();
    await configure(original.checkSearchRelevance);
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
