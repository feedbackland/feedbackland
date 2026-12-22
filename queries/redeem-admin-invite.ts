import "server-only";
import { DomainError } from "@/lib/domain-error";
import { sql } from "kysely";
import { db } from "@/db/db";
import { lock, locks } from "@/db/locks";
import { inviteRecipient, type Actor } from "@/lib/auth/authorization";
export async function redeemAdminInviteQuery(
  input: Actor & { adminInviteToken: string },
) {
  return db.transaction().execute(async (trx) => {
    await lock(trx, locks.membership);
    const email = await inviteRecipient(trx, input, true);
    const invite = await trx
      .selectFrom("admin_invites")
      .select(["id", "email"])
      .where("token", "=", input.adminInviteToken)
      .where("expiresAt", ">", sql<Date>`clock_timestamp()`)
      .forUpdate()
      .executeTakeFirst();
    if (!invite) throw new DomainError("NOT_FOUND", "Admin invite not found");
    if (invite.email.toLowerCase() !== email.toLowerCase())
      throw new DomainError("UNAUTHORIZED", "UNAUTHORIZED");
    await trx
      .updateTable("user")
      .set({ role: "admin" })
      .where("id", "=", input.userId)
      .execute();
    const consumed = await trx
      .deleteFrom("admin_invites")
      .where("id", "=", invite.id)
      .where("expiresAt", ">", sql<Date>`clock_timestamp()`)
      .returning("id")
      .executeTakeFirst();
    if (!consumed) throw new DomainError("NOT_FOUND", "Admin invite not found");
    await inviteRecipient(trx, input);
    return true;
  });
}
