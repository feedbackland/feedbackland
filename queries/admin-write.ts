import "server-only";
import type { Transaction } from "kysely";
import { db } from "@/db/db";
import type { DB } from "@/db/schema";
import { lock, locks } from "@/db/locks";
import { requireAdmin, type Actor } from "@/lib/auth/authorization";

export function adminWrite<T>(
  actor: Actor,
  write: (trx: Transaction<DB>) => Promise<T>,
) {
  return db.transaction().execute(async (trx) => {
    await lock(trx, locks.membership);
    await requireAdmin(trx, actor, true);
    const result = await write(trx);
    await requireAdmin(trx, actor);
    return result;
  });
}
