import "server-only";
import { sql, type Kysely } from "kysely";

// Registered in a disposable build context only. A rollback must leave this
// empty table and the migration ledger intact.
export async function up(db: Kysely<unknown>) {
  await sql`create table v3_probe (id integer primary key)`.execute(db);
}
