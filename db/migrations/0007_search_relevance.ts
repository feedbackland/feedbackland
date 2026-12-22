import "server-only";
import { sql, type Kysely } from "kysely";

export async function up(db: Kysely<unknown>) {
  await sql`alter table llm_usage
    drop constraint llm_usage_feature_check,
    add constraint llm_usage_feature_check check (feature in (
      'moderation','title','embed-write','embed-query','backfill','insights',
      'ask-ai','rewrite','check','probe','search-relevance'
    ))`.execute(db);
}
