import "server-only";

import { db } from "@/db/db";
import { sql } from "kysely";

export const getCommentsQuery = async ({
  postId,
  userId,
  limit,
  cursor,
}: {
  postId: string;
  userId?: string | null;
  limit: number;
  cursor: { id: string; createdAt: string } | null | undefined;
}) => {
  try {
    let query = db
      .selectFrom("comment")
      .leftJoin("user", (join) =>
        join.onRef("comment.authorId", "=", "user.id"),
      )
      .leftJoin("user_upvote", (join) =>
        join
          .onRef("comment.id", "=", "user_upvote.contentId")
          .on("user_upvote.userId", "=", userId || null),
      )
      .select([
        "comment.id",
        "comment.parentCommentId",
        "comment.postId",
        "comment.createdAt",
        "comment.updatedAt",
        "comment.revision",
        "comment.moderationState",
        "comment.authorId",
        "comment.content",
        "comment.upvotes",
        "user.name as authorName",
        sql<"admin" | "user" | null>`"user".role`.as("authorRole"),
        "user.image as authorImage",

        (eb) =>
          eb
            .case()
            .when("user_upvote.userId", "=", userId || null)
            .then(true)
            .else(false)
            .end()
            .as("hasUserUpvote"),
        // createdAt is stored to microseconds but the driver hands back a JS
        // Date, which only holds milliseconds. Paging on the rounded value
        // strands every comment inside the cursor's millisecond, so keep an
        // exact copy for the cursor. Stripped again before returning.
        sql<string>`to_char(${sql.ref("comment.createdAt")} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as(
          "createdAtExact",
        ),
      ])
      .where("comment.postId", "=", postId);

    if (cursor) {
      // Compare against the exact stored timestamp rather than reconstructing a
      // Date, which would round to milliseconds again. id breaks ties so the
      // sort is total and two comments in the same instant cannot hide each
      // other across a page boundary.
      const at = sql<Date>`${cursor.createdAt}::timestamptz`;

      query = query.where((eb) =>
        eb.or([
          eb("comment.createdAt", "<", at),
          eb.and([
            eb("comment.createdAt", "=", at),
            eb("comment.id", "<", cursor.id),
          ]),
        ]),
      );
    }

    query = query
      .orderBy("comment.createdAt", "desc")
      .orderBy("comment.id", "desc")
      .limit(limit + 1);

    const rows = await query.execute();

    // The extra row indicates another page. Use the exact timestamp of the
    // last returned comment so the look-ahead row stays on the next page.
    let nextCursor: typeof cursor | undefined;
    const comments = rows
      .slice(0, limit)
      .map(({ createdAtExact, ...comment }, index) => {
        if (rows.length > limit && index === limit - 1)
          nextCursor = { id: comment.id, createdAt: createdAtExact };
        return comment;
      });

    return {
      comments,
      nextCursor,
    };
  } catch (error) {
    throw error;
  }
};
