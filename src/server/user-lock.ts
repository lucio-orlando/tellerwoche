import { eq, type SQL } from "drizzle-orm";
import type { Transaction } from "@/db/client";
import { user } from "@/db/schema/auth";
import { household, person } from "@/db/schema/people";
import { idInput } from "./ids";

// To rule out deadlocks, every transaction locks in this order: users (by ID), people (by ID), links (by
// ID, with `lockLinks`), sessions and challenges, then the shopping list of the household (`lockList`), then
// planned meals: first all that are no leftovers, then the leftovers, each by ID. Then come foods and their
// stock, by ID and all of one transaction at once (`lockFoods`), and events last.
//
// Whoever changes anything that the list depends on uses `changeList`, which locks the list first and
// calculates it again at the end. That needs more foods than most changes, for example those of all planned
// meals, so the first `lockFoods` already locks these as well. Meals have to be locked before it. Locking the
// same foods again is harmless.

export type LockedUser = typeof user.$inferSelect;
export type LockedPerson = typeof person.$inferSelect;

/**
 * Makes changes to one login wait for each other. "No key update" still lets other transactions
 * refer to the user, for example with a new link.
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
  const [actingKey, otherKey] = [idInput.parse(actingId), idInput.parse(otherId)];
  const lockOther = () => tx.select({ id: user.id }).from(user).where(eq(user.id, otherId)).for("update");
  if (otherKey < actingKey) await lockOther();
  const acting = await lockUser(tx, actingId);
  if (otherKey > actingKey) await lockOther();
  return acting;
}

/**
 * Makes invitations for a person, their acceptance and the removal of the login wait for each other.
 * Events and ticked items may still refer to the person.
 */
export async function lockPerson(tx: Transaction, where: SQL | undefined): Promise<LockedPerson | undefined> {
  const [locked] = await tx.select().from(person).where(where).for("no key update");
  return locked;
}

const holdingList = new WeakSet<Transaction>();

/**
 * Makes everything wait for each other that changes the shopping list of a household or what it is calculated
 * from: meals, recipes, foods and stock. The lock is the row of the household, as there may be no list yet,
 * and somebody could start one while a meal is being saved. Rows may still refer to the household.
 */
export async function lockList(tx: Transaction, householdId: string): Promise<void> {
  await tx.select({ id: household.id }).from(household).where(eq(household.id, householdId)).for("no key update");
  holdingList.add(tx);
}

/** Finds a change of the stock that forgets the list, the first time it runs. */
export function assertListLocked(tx: Transaction): void {
  if (!holdingList.has(tx)) throw new Error("A change of the stock has to go through changeList");
}
