import { eq } from "drizzle-orm";
import { user } from "@/db/schema/auth";
import type { Transaction } from "./session";

export type LockedUser = typeof user.$inferSelect;

/**
 * Makes changes to one login wait for each other. To rule out deadlocks, every transaction that
 * touches an existing user takes this lock first, and links, sessions and challenges after it.
 *
 * "No key update" still lets other transactions refer to the user, for example with a new link.
 */
export async function lockUser(tx: Transaction, userId: string): Promise<LockedUser | undefined> {
  const [locked] = await tx.select().from(user).where(eq(user.id, userId)).for("no key update");
  return locked;
}
