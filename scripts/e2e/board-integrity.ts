import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { db } from "../../db/db";
import { migrateAndSeed } from "../../lib/boot";
import { migrations } from "../../db/migrations";
import { runtimeState } from "../../lib/runtime-state";
import { seedUser } from "./v19-auth-invariants";
import { vote } from "../../queries/vote";
import { updateSettingsQuery } from "../../queries/update-settings";
import { getAdminInviteQuery } from "../../queries/get-admin-invite";
import { deleteAdminQuery } from "../../queries/delete-admin";
import { deleteAdminInviteQuery } from "../../queries/delete-admin-invite";
import { createAdminInviteQuery } from "../../queries/create-admin-invite";
import { redeemAdminInviteQuery } from "../../queries/redeem-admin-invite";
import { consumeRateLimit } from "../../queries/check-rate-limit";
import { updateCommentQuery } from "../../queries/update-comment";
import { createCommentQuery } from "../../queries/create-comment";
import { getActivityFeedQuery } from "../../queries/get-activity-feed";
import { getCommentsQuery } from "../../queries/get-comments";
import { getActivityFeedMetaDataQuery } from "../../queries/get-activity-feed-meta-data";
import { updateFeedbackPostStatusQuery } from "../../queries/update-feedback-post-status";
import { getInsightsInputs } from "../../queries/get-insights-inputs";
import { searchTicket } from "./search-ticket";

export async function boardIntegrity() {
  const prior = Object.fromEntries(
    Object.entries(migrations).filter(([id]) => id < "0009"),
  );
  runtimeState().authSecret = (await migrateAndSeed(prior)).authSecret;
  const admin = await seedUser("board-integrity-admin", "admin");
  const voter = await seedUser("board-integrity-voter");
  const post = await db
    .insertInto("feedback")
    .values({
      title: "Integrity marker",
      description: "Integrity marker",
      plainText: "Integrity marker",
      category: "idea",
      upvotes: "-1",
      moderationState: "disabled",
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  const statusContent =
    'Updated status to <span data-type="status" data-id="' +
    post.id +
    '" data-label="planned">planned</span>';
  const legacy = {
    content: statusContent,
    plainText: "Updated status to planned",
    authorId: admin.userId,
    postId: post.id,
    moderationState: "disabled",
  };
  const old = [
    await db.transaction().execute(async (trx) => {
      await trx
        .updateTable("feedback")
        .set({ status: "planned" })
        .where("id", "=", post.id)
        .execute();
      return trx
        .insertInto("comment")
        .values({ ...legacy, upvotes: "7" })
        .returning("id")
        .executeTakeFirstOrThrow();
    }),
    ...(await db
      .insertInto("comment")
      .values([
        {
          ...legacy,
          content: "Updated status to none",
          plainText: "Updated status to none",
        },
        legacy,
      ])
      .returning("id")
      .execute()),
  ];
  await db
    .insertInto("user_upvote")
    .values(
      [post.id, randomUUID()].map((contentId) => ({
        contentId,
        userId: voter.userId,
      })),
    )
    .execute();
  const throughNine = Object.fromEntries(
    Object.entries(migrations).filter(([id]) => id < "0010"),
  );
  await migrateAndSeed(throughNine);
  const predicate = async (index: string) =>
    (
      await sql<{
        predicate: string;
      }>`select pg_get_expr(indpred, indrelid) as predicate
      from pg_index where indexrelid=to_regclass(${index})`.execute(db)
    ).rows[0]?.predicate;
  const oldIndex = "comment_insights_activity_idx";
  assert.match((await predicate(oldIndex)) ?? "", /starts_with/);
  await migrateAndSeed({
    ...throughNine,
    "0010_discussion_index": {
      async up(trx) {
        await sql`drop index comment_insights_activity_idx;
          create index comment_insights_activity_idx on comment("postId", "createdAt" desc, id)
          where not "isStatusChange"`.execute(trx);
      },
    },
  });
  assert.match(
    (await predicate(oldIndex)) ?? "",
    /^\(?NOT "isStatusChange"\)?$/i,
  );
  await migrateAndSeed();
  assert.equal(await predicate(oldIndex), undefined);
  const perPost = (await predicate("comment_post_discussion_idx")) ?? "";
  assert.match(perPost, /"postId" IS NOT NULL/i);
  assert.match(perPost, /NOT "isStatusChange"/i);
  assert.equal(
    (await db.selectFrom("user_upvote").selectAll().execute()).length,
    1,
  );
  assert.deepEqual(
    (await db.selectFrom("comment").select(["id", "isStatusChange"]).execute())
      .map((row) => [row.id, row.isStatusChange])
      .sort(),
    [
      [old[0].id, true],
      [old[1].id, false],
      [old[2].id, false],
    ].sort(),
  );
  const config = await db
    .updateTable("settings")
    .set({ setupCompletedAt: new Date() })
    .where("id", "=", 1)
    .returningAll()
    .executeTakeFirstOrThrow();
  const quota = { key: "integrity-rate", limit: 1, windowSeconds: 60 };
  assert.deepEqual(await consumeRateLimit(quota), { allowed: true });
  assert.deepEqual(await consumeRateLimit(quota), { allowed: false });
  assert.equal(
    (await sql<{ name: string }>`select current_schema() as name`.execute(db))
      .rows[0].name,
    "board_data",
  );
  for (const [table, id, initial] of [
    ["feedback", post.id, 1],
    ["comment", old[0].id, 0],
  ] as const) {
    const totals = async (n: number) => {
      const memberships = await db
        .selectFrom("user_upvote")
        .select("userId")
        .where("contentId", "=", id)
        .execute();
      const target = await db
        .selectFrom(table)
        .select("upvotes")
        .where("id", "=", id)
        .executeTakeFirstOrThrow();
      assert.equal(Number(target.upvotes), memberships.length);
      assert.equal(memberships.length, n);
    };
    await totals(initial);
    for (const desired of [true, false, false, true]) {
      await Promise.all(
        Array.from({ length: 4 }, () =>
          vote(table, id, voter.userId, true, desired),
        ),
      );
      await totals(Number(desired));
    }
    await vote(table, id, voter.userId, false);
    await totals(1);
    await vote(table, id, voter.userId, true);
    await totals(0);
    await Promise.all([
      vote(table, id, voter.userId, true),
      vote(table, id, voter.userId, true),
    ]);
    await totals(0);
    await assert.rejects(
      vote(table, randomUUID(), voter.userId, true, true),
      /no longer exists/,
    );
    await vote(table, id, voter.userId, true, true);
  }
  await db.deleteFrom("user").where("id", "=", voter.userId).execute();
  for (const [table, id] of [
    ["feedback", post.id],
    ["comment", old[0].id],
  ] as const)
    assert.equal(
      Number(
        (
          await db
            .selectFrom(table)
            .select("upvotes")
            .where("id", "=", id)
            .executeTakeFirstOrThrow()
        ).upvotes,
      ),
      0,
    );
  assert.deepEqual(
    await db.selectFrom("user_upvote").selectAll().execute(),
    [],
  );

  // Deterministically advance the relevant expiry at the write boundary.
  // Changes made by the effect and its trigger must both roll back.
  await sql`create function expire_fixture_session() returns trigger language plpgsql as $b$ begin update auth_session set "expiresAt"=clock_timestamp() where "userId"=TG_ARGV[0]; return new; end $b$`.execute(
    db,
  );
  await sql`create trigger after_settings after update on settings for each row execute function expire_fixture_session('board-integrity-admin')`.execute(
    db,
  );
  const settings = {
    ...admin,
    expectedRevision: String(config.revision),
    platformTitle: "After integrity edit",
  };
  await assert.rejects(
    updateSettingsQuery(settings),
    /first-party administrator/,
  );
  const unchanged = await db
    .selectFrom("settings")
    .selectAll()
    .where("id", "=", 1)
    .executeTakeFirstOrThrow();
  assert.equal(unchanged.platformTitle, config.platformTitle);
  assert.equal(unchanged.revision, config.revision);
  await sql`drop trigger after_settings on settings`.execute(db);
  assert.equal(
    (await updateSettingsQuery(settings)).platformTitle,
    settings.platformTitle,
  );

  const revokeTarget = await createAdminInviteQuery({
    ...admin,
    email: "revoked@fixture.invalid",
  });
  await sql`create trigger after_invite after insert or delete on admin_invites for each row execute function expire_fixture_session('board-integrity-admin')`.execute(
    db,
  );
  await assert.rejects(
    createAdminInviteQuery({ ...admin, email: "rolledback@fixture.invalid" }),
    /first-party administrator/,
  );
  await assert.rejects(
    deleteAdminInviteQuery({ ...admin, adminInviteId: revokeTarget.id }),
    /first-party administrator/,
  );
  assert.deepEqual(
    (await db.selectFrom("admin_invites").select("id").execute()).map(
      (row) => row.id,
    ),
    [revokeTarget.id],
  );
  await sql`drop trigger after_invite on admin_invites`.execute(db);
  await deleteAdminInviteQuery({ ...admin, adminInviteId: revokeTarget.id });
  const demoted = await seedUser("board-integrity-second-admin", "admin");
  await sql`create trigger after_demotion after update of role on "user" for each row execute function expire_fixture_session('board-integrity-admin')`.execute(
    db,
  );
  await assert.rejects(
    deleteAdminQuery({ ...admin, adminId: demoted.userId }),
    /first-party administrator/,
  );
  assert.equal(
    (
      await db
        .selectFrom("user")
        .select("role")
        .where("id", "=", demoted.userId)
        .executeTakeFirstOrThrow()
    ).role,
    "admin",
  );
  await sql`drop trigger after_demotion on "user"`.execute(db);
  await deleteAdminQuery({ ...admin, adminId: demoted.userId });
  const invited = await seedUser("board-integrity-invited");
  const email = invited.userId + "@fixture.invalid";
  const invite = await createAdminInviteQuery({ ...admin, email });
  const lookup = { adminInviteToken: invite.token };
  assert.deepEqual(await getAdminInviteQuery(lookup), {
    email,
    expiresAt: invite.expiresAt,
  });
  await sql`create trigger after_promotion after update of role on "user" for each row execute function expire_fixture_session('board-integrity-invited')`.execute(
    db,
  );
  const redeem = () => redeemAdminInviteQuery({ ...invited, ...lookup });
  await assert.rejects(redeem(), /UNAUTHORIZED/);
  await sql`drop trigger after_promotion on "user"`.execute(db);
  assert.equal(
    (
      await db
        .selectFrom("user")
        .select("role")
        .where("id", "=", invited.userId)
        .executeTakeFirstOrThrow()
    ).role,
    "user",
  );
  assert.equal((await getAdminInviteQuery(lookup)).email, email);
  await sql`create function expire_fixture_invite() returns trigger language plpgsql as $b$ begin update admin_invites set "expiresAt"=clock_timestamp(); return new; end $b$`.execute(
    db,
  );
  await sql`create trigger expire_invite after update of role on "user" for each row execute function expire_fixture_invite()`.execute(
    db,
  );
  await assert.rejects(redeem(), /not found/);
  assert.equal((await getAdminInviteQuery(lookup)).email, email);
  await sql`drop trigger expire_invite on "user"`.execute(db);
  await db
    .updateTable("admin_invites")
    .set({ expiresAt: new Date(0) })
    .where("id", "=", invite.id)
    .execute();
  await assert.rejects(getAdminInviteQuery(lookup), /not found/);
  await assert.rejects(redeem(), /not found/);
  await db
    .updateTable("admin_invites")
    .set({ expiresAt: invite.expiresAt })
    .where("id", "=", invite.id)
    .execute();
  assert.equal(await redeem(), true);
  await assert.rejects(getAdminInviteQuery(lookup), /not found/);

  await updateFeedbackPostStatusQuery({
    ...admin,
    postId: post.id,
    status: "in progress",
  });
  const discussions = await Promise.all(
    [
      "Updated status to Integrity marker",
      "<p>Updated status to Integrity marker</p>",
    ].map((content) =>
      createCommentQuery({
        postId: post.id,
        parentCommentId: null,
        content,
        authorId: admin.userId,
        sessionId: admin.sessionId,
      }),
    ),
  );
  const thread = await getCommentsQuery({
    postId: post.id,
    limit: 20,
    cursor: null,
    userId: admin.userId,
  });
  assert.equal(thread.comments.length, 6);
  assert.equal(
    (await getActivityFeedMetaDataQuery(admin)).unseenCommentCount,
    4,
  );
  assert.equal(
    (await db.transaction().execute(getInsightsInputs)).snapshot.posts.find(
      (p) => p.id === post.id,
    )?.comments,
    4,
  );
  for (const searchValue of ["", "Integrity marker"])
    for (const excludeFeedback of [true, false])
      for (const excludeComments of [true, false])
        for (const postFilter of ["none", "status", "categories"]) {
          const page = await getActivityFeedQuery({
            ...admin,
            page: 1,
            pageSize: 100,
            orderBy: "newest",
            status: postFilter === "status" ? "in progress" : null,
            categories: postFilter === "categories" ? ["idea"] : null,
            excludeFeedback,
            excludeComments,
            searchValue,
            unseenOnly: false,
            capability: searchValue ? searchTicket() : undefined,
          });
          const expected = [
            ...(!excludeFeedback ? [post.id] : []),
            ...(!excludeComments && postFilter === "none"
              ? [
                  ...discussions.map((c) => c.id),
                  ...(!searchValue ? [old[1].id, old[2].id] : []),
                ]
              : []),
          ];
          assert.deepEqual(
            page.items.map((row) => row.id).sort(),
            expected.sort(),
            JSON.stringify({
              searchValue,
              excludeFeedback,
              excludeComments,
              postFilter,
            }),
          );
        }
  const edited = await updateCommentQuery({
    ...admin,
    commentId: old[0].id,
    expectedRevision: "1",
    content: "Updated status to a new discussion",
  });
  assert.equal(edited.isStatusChange, false);
  assert.equal(
    (await getActivityFeedMetaDataQuery(admin)).unseenCommentCount,
    5,
  );
  const transient = await db
    .insertInto("comment")
    .values({
      postId: post.id,
      content: "Transient comment",
      plainText: "Transient comment",
      moderationState: "disabled",
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  const [voted, removed] = await Promise.allSettled([
    vote("comment", transient.id, admin.userId, true, true),
    db.deleteFrom("comment").where("id", "=", transient.id).execute(),
  ]);
  assert(removed.status === "fulfilled");
  if (voted.status === "rejected")
    assert.match(String(voted.reason), /no longer exists/);
  assert.deepEqual(
    await db
      .selectFrom("user_upvote")
      .selectAll()
      .where("contentId", "=", transient.id)
      .execute(),
    [],
  );
  await vote("comment", old[0].id, admin.userId, true, true);
  await vote("feedback", post.id, admin.userId, true, true);
  await db.deleteFrom("feedback").where("id", "=", post.id).execute();
  assert.deepEqual(
    await db.selectFrom("user_upvote").selectAll().execute(),
    [],
  );
  console.log(
    "Custom-schema upgrade, rate limits, authorization, votes and Activity passed",
  );
}
