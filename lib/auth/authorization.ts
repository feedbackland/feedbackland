import "server-only";
import { DomainError } from "@/lib/domain-error";
import { sql, type Kysely } from "kysely";
import type { DB } from "../../db/schema";
import { canAdministerSession, freshFirstPartySession } from "./session-policy";
export type Actor = { userId: string; sessionId?: string | null };
// Never accept a role/canAdminister flag from a request or caller. Re-read under
// the membership lock when a mutation depends on administrative authority.
async function actorRow(trx: Kysely<DB>, actor: Actor, hold = false) {
  if (!actor.sessionId) return undefined;
  const query = trx
    .selectFrom("auth_session")
    .innerJoin("user", "user.id", "auth_session.userId")
    .where("auth_session.id", "=", actor.sessionId)
    .where("user.id", "=", actor.userId)
    .select([
      "auth_session.id",
      "auth_session.userId",
      "auth_session.createdAt",
      "auth_session.expiresAt",
      "auth_session.scope",
      "user.role",
      "user.email",
      sql<Date>`clock_timestamp()`.as("now"),
    ]);
  if (!hold) return query.executeTakeFirst();
  const row = await query.forShare(["auth_session", "user"]).executeTakeFirst();
  if (!row) return undefined;
  // Volatile select expressions can run before PostgreSQL obtains the row lock.
  const { rows } = await sql<{
    now: Date;
  }>`select clock_timestamp() as now`.execute(trx);
  return { ...row, now: rows[0].now };
}
export async function inviteRecipient(
  trx: Kysely<DB>,
  actor: Actor,
  hold = false,
) {
  const row = await actorRow(trx, actor, hold);
  if (
    !row ||
    !freshFirstPartySession(
      { user: { id: row.userId }, session: row },
      row.now.getTime(),
    )
  )
    throw new DomainError("UNAUTHORIZED", "UNAUTHORIZED");
  return row.email;
}
export async function canAdminister(
  trx: Kysely<DB>,
  actor: Actor,
  hold = false,
) {
  const row = await actorRow(trx, actor, hold);
  return (
    !!row &&
    canAdministerSession(
      { user: { id: row.userId, role: row.role }, session: row },
      row.now.getTime(),
    )
  );
}
export async function authorizeContentWrite(
  trx: Kysely<DB>,
  actor: Actor,
  hold = false,
) {
  const row = await actorRow(trx, actor, hold);
  if (!row || row.expiresAt <= row.now)
    throw new DomainError("UNAUTHORIZED", "Sign in to continue");
  return canAdministerSession(
    { user: { id: row.userId, role: row.role }, session: row },
    row.now.getTime(),
  );
}
export async function requireAdmin(
  trx: Kysely<DB>,
  actor: Actor,
  hold = false,
) {
  if (!(await canAdminister(trx, actor, hold)))
    throw new DomainError(
      "FORBIDDEN",
      "Sign in again with a first-party administrator session",
    );
}
