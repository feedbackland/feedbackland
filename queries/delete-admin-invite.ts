import "server-only";
import { adminWrite } from "./admin-write";
import type { Actor } from "@/lib/auth/authorization";
export async function deleteAdminInviteQuery(
  input: Actor & { adminInviteId: string },
) {
  return adminWrite(input, async (trx) => {
    return trx
      .deleteFrom("admin_invites")
      .where("id", "=", input.adminInviteId)
      .returning("id")
      .executeTakeFirstOrThrow();
  });
}
