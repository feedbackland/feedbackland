import "server-only";
import { sql } from "kysely";
import { DomainError } from "@/lib/domain-error";

import { db } from "@/db/db";

export async function getAdminInviteQuery({
  adminInviteToken,
}: {
  adminInviteToken: string;
}) {
  const adminInvite = await db
    .selectFrom("admin_invites")
    .where("token", "=", adminInviteToken)
    .where("expiresAt", ">", sql<Date>`clock_timestamp()`)
    .select(["email", "expiresAt"])
    .executeTakeFirst();

  if (!adminInvite) {
    throw new DomainError("NOT_FOUND", "Admin invite not found");
  }

  return adminInvite;
}
