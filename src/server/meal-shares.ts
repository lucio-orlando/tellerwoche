import { and, asc, eq, gte, inArray, isNull, type SQL, sql } from "drizzle-orm";
import { person } from "@/db/schema/people";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { todayInZurich } from "@/domain/dates";
import { keepLeftovers } from "@/domain/meal";
import { suggestShares } from "@/domain/portions";
import type { Transaction } from "./session";

// How a dish is divided. Callers follow the order of locks in user-lock.ts: people before meals.

export type Eater = { personId: string; kcalGoal: number | null };

/**
 * The people of the household among these, with their goals. Until the transaction ends, nobody can
 * change a goal or remove one of them, or their share would be out of date from the start.
 */
export function lockEaters(tx: Transaction, householdId: string, personIds: string[]): Promise<Eater[]> {
  return tx
    .select({ personId: person.id, kcalGoal: person.goalKcal })
    .from(person)
    .where(and(eq(person.householdId, householdId), inArray(person.id, personIds), isNull(person.removedAt)))
    .orderBy(asc(person.id))
    .for("share");
}

/** Divides the dishes that are split automatically and that this person eats from today on, after a change of goals. */
export async function splitAgain(tx: Transaction, householdId: string, personId: string): Promise<void> {
  const isAutomatic = and(eq(plannedMeal.type, "recipe"), eq(plannedMeal.sharesByHand, false));
  await split(tx, await lockComingMeals(tx, householdId, personId, isAutomatic));
}

/**
 * Takes a person out of all meals from today on. Dishes are split again, also those that were split by
 * hand. A meal that was only for this person goes, unless something of it was to be left over.
 */
export async function leaveMeals(tx: Transaction, householdId: string, personId: string): Promise<void> {
  const meals = await lockComingMeals(tx, householdId, personId);
  const isAmong = (some: LockedMeal[]) => inArray(mealShare.mealId, some.map(({ id }) => id));
  await tx.delete(mealShare).where(and(eq(mealShare.personId, personId), isAmong(meals)));
  const others = await tx.selectDistinct({ mealId: mealShare.mealId }).from(mealShare).where(isAmong(meals));
  const hasEaters = new Set(others.map(({ mealId }) => mealId));
  const isKept = ({ id, guests, leftoverShare }: LockedMeal) => hasEaters.has(id) || Boolean(guests || leftoverShare);
  const { kept = [], empty = [] } = Object.groupBy(meals, (meal) => (isKept(meal) ? "kept" : "empty"));
  await tx.delete(plannedMeal).where(inArray(plannedMeal.id, empty.map(({ id }) => id)));
  // Whoever has one of them open still sees the person.
  await tx
    .update(plannedMeal)
    .set({ version: sql`${plannedMeal.version} + 1` })
    .where(inArray(plannedMeal.id, kept.map(({ id }) => id)));
  await split(tx, kept.filter(({ type }) => type === "recipe"));
}

type LockedMeal = typeof plannedMeal.$inferSelect;

function lockComingMeals(tx: Transaction, householdId: string, personId: string, where?: SQL): Promise<LockedMeal[]> {
  const eaten = tx.select({ id: mealShare.mealId }).from(mealShare).where(eq(mealShare.personId, personId));
  return tx
    .select()
    .from(plannedMeal)
    .where(
      and(
        eq(plannedMeal.householdId, householdId),
        eq(plannedMeal.status, "planned"),
        gte(plannedMeal.date, todayInZurich()),
        inArray(plannedMeal.id, eaten),
        where,
      ),
    )
    .orderBy(sql`${plannedMeal.type} = 'leftover'`, asc(plannedMeal.id))
    .for("no key update");
}

/** Reads the goals only now that the dishes are locked, so that of two changes at once the last sees both. */
async function split(tx: Transaction, dishes: LockedMeal[]): Promise<void> {
  if (dishes.length === 0) return;
  const ids = dishes.map(({ id }) => id);
  const eaters = await tx
    .select({ mealId: mealShare.mealId, personId: mealShare.personId, kcalGoal: person.goalKcal })
    .from(mealShare)
    .innerJoin(person, eq(person.id, mealShare.personId))
    .where(inArray(mealShare.mealId, ids));
  const taken = await tx
    .select({ mealId: plannedMeal.sourceMealId, share: sql<number>`sum(${mealShare.share})::int` })
    .from(plannedMeal)
    .innerJoin(mealShare, eq(mealShare.mealId, plannedMeal.id))
    .where(inArray(plannedMeal.sourceMealId, ids))
    .groupBy(plannedMeal.sourceMealId);
  for (const { id, householdId, guests, servingsToCook } of dishes) {
    const suggested = suggestShares({
      eaters: eaters.filter(({ mealId }) => mealId === id),
      guests: guests!,
      servingsToCook: servingsToCook!,
    });
    // Leftovers that somebody has planned stay, even if another split would leave less.
    const { shares, ...rest } = keepLeftovers(suggested, taken.find(({ mealId }) => mealId === id)?.share ?? 0);
    await tx.update(plannedMeal).set({ ...rest, sharesByHand: false }).where(eq(plannedMeal.id, id));
    const rows = Object.entries(shares).map(([personId, share]) => ({ householdId, mealId: id, personId, share }));
    if (rows.length === 0) continue;
    await tx
      .insert(mealShare)
      .values(rows)
      .onConflictDoUpdate({ target: [mealShare.mealId, mealShare.personId], set: { share: sql`excluded.share` } });
  }
}
