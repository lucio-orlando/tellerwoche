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

/**
 * For a change to the login of someone else: locks the acting user and the other one, in the same
 * order for everyone. The stronger lock on the other keeps new links for them waiting as well, so
 * that `lockLinks` finds all there are.
 */
export async function lockUsers(tx: Transaction, actingId: string, otherId: string): Promise<LockedUser | undefined> {
  const lockOther = () => tx.select({ id: user.id }).from(user).where(eq(user.id, otherId)).for("update");
  if (otherId < actingId) await lockOther();
  const acting = await lockUser(tx, actingId);
  if (otherId > actingId) await lockOther();
  return acting;
}
