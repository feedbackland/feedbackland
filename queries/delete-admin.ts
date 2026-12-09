import "server-only";
import { DomainError } from "@/lib/domain-error";
import { adminWrite } from "./admin-write";
import type { Actor } from "@/lib/auth/authorization";
export async function deleteAdminQuery(input: Actor & { adminId: string }) {
  return adminWrite(input, async (trx) => {
    const admins = await trx
      .selectFrom("user")
      .select("id")
      .where("role", "=", "admin")
      .orderBy("id")
      .forUpdate()
      .execute();
    if (
      input.adminId === input.userId ||
      (admins.some((u) => u.id === input.adminId) && admins.length <= 1)
    )
      throw new DomainError("BAD_REQUEST", "LAST_ADMIN");
    return trx
      .updateTable("user")
      .set({ role: "user" })
      .where("id", "=", input.adminId)
      .returning("id")
      .executeTakeFirstOrThrow();
  });
}
