import "server-only";
import { sql, type Kysely } from "kysely";

export async function up<T>(db: Kysely<T>) {
  // A per-post query implies this predicate. A board-wide distance scan does
  // not, so PostgreSQL keeps the vector index available for global Activity.
  await sql`drop index if exists comment_insights_activity_idx;
    create index if not exists comment_post_discussion_idx on comment("postId", "createdAt" desc, id)
    where "postId" is not null and not "isStatusChange"`.execute(db);
}
