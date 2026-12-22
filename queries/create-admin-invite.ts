import "server-only";
import { sql } from "kysely";
import { DomainError } from "@/lib/domain-error";
import { adminWrite } from "./admin-write";
import type { Actor } from "@/lib/auth/authorization";
export async function createAdminInviteQuery(input: Actor & { email: string }) {
  return adminWrite(input, async (trx) => {
    const email = input.email.trim().toLowerCase();
    const existing = await trx
      .selectFrom("admin_invites")
      .select("id")
      .where("email", "=", email)
      .where("expiresAt", ">", sql<Date>`clock_timestamp()`)
      .executeTakeFirst();
    if (existing) throw new DomainError("CONFLICT", "INVITE_EXISTS");
    return trx
      .insertInto("admin_invites")
      .values({ email })
      .returningAll()
      .executeTakeFirstOrThrow();
  });
}
