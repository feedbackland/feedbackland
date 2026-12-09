import "server-only";
import { db } from "@/db/db";
import { DomainError } from "@/lib/domain-error";

export async function vote(
  table: "feedback" | "comment",
  contentId: string,
  userId: string,
  allowUndo: boolean,
  voted?: boolean,
) {
  return db.transaction().execute(async (trx) => {
    const user = await trx
      .selectFrom("user")
      .select("id")
      .where("id", "=", userId)
      .forKeyShare()
      .executeTakeFirst();
    if (!user) throw new DomainError("UNAUTHORIZED", "Sign in to vote");
    const target = await trx
      .selectFrom(table)
      .select("id")
      .where("id", "=", contentId)
      .forUpdate()
      .executeTakeFirst();
    if (!target)
      throw new DomainError("NOT_FOUND", "This item no longer exists");
    // Explicit desired states are idempotent. Legacy requests toggle while
    // holding the target lock. An add-only request cannot remove a vote.
    let delta = 0;
    if (allowUndo && voted !== true) {
      const removed = await trx
        .deleteFrom("user_upvote")
        .where("userId", "=", userId)
        .where("contentId", "=", contentId)
        .returning("contentId")
        .executeTakeFirst();
      if (removed) delta = -1;
    }
    if (!delta && voted !== false) {
      const added = await trx
        .insertInto("user_upvote")
        .values({ userId, contentId })
        .onConflict((c) => c.columns(["userId", "contentId"]).doNothing())
        .returning("contentId")
        .executeTakeFirst();
      if (added) delta = 1;
    }
    if (delta)
      await trx
        .updateTable(table)
        .set(({ eb }) => ({ upvotes: eb("upvotes", "+", String(delta)) }))
        .where("id", "=", contentId)
        .execute();
    return { success: true };
  });
}
