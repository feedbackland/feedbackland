import "server-only";
import { sql, type Kysely } from "kysely";

export async function up<T>(db: Kysely<T>) {
  // Older binaries strictly validate the shared options JSON. Keep the new
  // query-only preference in an additive column so they can still read it.
  await sql`alter table ai_settings add column "querySearchEnabled" boolean`.execute(
    db,
  );
  // Retire excerpt consent even for older replicas reading the same database.
  await sql`update ai_settings set
    "querySearchEnabled"=(options->>'checkSearchRelevance')::boolean,
    options=options-'checkSearchRelevance'
    where jsonb_typeof(options->'checkSearchRelevance')='boolean'`.execute(db);
  await sql`alter table ai_settings add constraint ai_settings_query_only_search
    check ((options->'checkSearchRelevance') is distinct from 'true'::jsonb)`.execute(
    db,
  );
}
