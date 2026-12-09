import "server-only";
import { sql, type Kysely } from "kysely";

export async function up<T>(db: Kysely<T>) {
  // Match the Insights report's bounded activity scan after comment classification.
  await sql`drop index comment_insights_activity_idx;
    create index comment_insights_activity_idx on comment("postId", "createdAt" desc, id)
    where not "isStatusChange"`.execute(db);
}
