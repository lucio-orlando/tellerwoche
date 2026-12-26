import { and, asc, eq, gte, inArray, isNotNull, ne, or, type SQL, sql } from "drizzle-orm";
import type { Transaction } from "@/db/client";
import { person } from "@/db/schema/people";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { todayInZurich } from "@/domain/dates";
import { keepLeftovers, withLeftoverShare } from "@/domain/meal";
import { isOver } from "@/domain/planned";
import { keepServings, type Portions, suggestShares, WHOLE } from "@/domain/portions";
import { cookedFor, plannedServings } from "@/domain/to-cook";
import type { MemberCtx } from "./ctx";
import { markCooked } from "./meal-settling";
import type { MealRow } from "./planned-meals";

// How a dish is divided. Callers follow the order of locks in user-lock.ts: people before meals.

/** Of a leftover: whether it takes something of its dish. One that was skipped gives its share back. */
export const isTaking = ne(plannedMeal.status, "skipped");

export type Eater = { personId: string; kcalGoal: number | null };

/**
 * The people of the household among these, with their goals, also those who were removed: past meals keep
 * them. Until the transaction ends, nobody can change a goal or remove one of them, or their share would be
 * out of date from the start.
 */
export function lockEaters(
  tx: Transaction,
  householdId: string,
  personIds: string[],
): Promise<(Eater & { isRemoved: boolean })[]> {
  return tx
    .select({ personId: person.id, kcalGoal: person.goalKcal, isRemoved: sql<boolean>`${person.removedAt} is not null` })
    .from(person)
    .where(and(eq(person.householdId, householdId), inArray(person.id, personIds)))
    .orderBy(asc(person.id))
    .for("share");
}

/**
 * Divides the dishes again that are split automatically and that this person still is to eat, after a change of
 * goals. What was eaten today does not change because of a new goal.
 */
export async function splitAgain(tx: Transaction, householdId: string, personId: string): Promise<void> {
  const meals = await lockMealsOf(tx, householdId, personId);
  const now = new Date();
  await splitAutomatic(tx, meals.filter((meal) => !isOver(meal, now)));
}

/**
 * Takes a person out of all meals that are still to come. Dishes are split again, also those that were split by
 * hand, and less is cooked where there was one serving for everybody. A meal that was only for this person
 * goes, unless something of it was to be left over. What is over today counts as cooked from now on, as it does
 * tomorrow anyway: it was eaten with them. A dish that is cooked already, also one for a later day, keeps its table.
 */
export async function leaveMeals(tx: Transaction, ctx: MemberCtx, personId: string): Promise<void> {
  const now = new Date();
  const meals = (await lockMealsOf(tx, ctx.householdId, personId)).filter(isComing);
  const { over = [], coming = [] } = Object.groupBy(meals, (meal) => (isOver(meal, now) ? "over" : "coming"));
  await markCooked(tx, ctx, over.map(({ id }) => id), now);
  await takeOut(tx, coming, eq(mealShare.personId, personId));
}

/**
 * The same for these locked meals and everybody who was removed while they were not planned. Whoever is
 * removed later waits for the lock and finds them. With `isCooked`, how much there is of it is a fact.
 */
export async function leaveRemoved(tx: Transaction, meals: MealRow[], { isCooked }: { isCooked: boolean }): Promise<void> {
  const removed = tx.select({ id: person.id }).from(person).where(isNotNull(person.removedAt));
  await takeOut(tx, meals, inArray(mealShare.personId, removed), { isCooked });
}

async function takeOut(tx: Transaction, locked: MealRow[], isLeaving: SQL, { isCooked = false } = {}): Promise<void> {
  const meals = locked.filter(isComing);
  const now = new Date();
  const toCook = isCooked ? [] : meals.filter((meal) => meal.type === "recipe" && !isOver(meal, now));
  const before = await seatsOf(tx, toCook);
  const isAmong = (some: MealRow[]) => inArray(mealShare.mealId, some.map(({ id }) => id));
  const eaten = await tx
    .delete(mealShare)
    .where(and(isLeaving, isAmong(meals)))
    .returning({ mealId: mealShare.mealId });
  const left = new Set(eaten.map(({ mealId }) => mealId));
  const others = await tx.selectDistinct({ mealId: mealShare.mealId }).from(mealShare).where(isAmong(meals));
  const hasEaters = new Set(others.map(({ mealId }) => mealId));
  const isEmpty = ({ id, guests, leftoverShare }: MealRow) => left.has(id) && !hasEaters.has(id) && !guests && !leftoverShare;
  const { kept = [], empty = [] } = Object.groupBy(meals, (meal) => (isEmpty(meal) ? "empty" : "kept"));
  await tx.delete(plannedMeal).where(inArray(plannedMeal.id, empty.map(({ id }) => id)));
  const changed = kept.filter(({ id }) => left.has(id));
  const { less, leftovers } = await cookForTheOthers(tx, toCook.filter(({ id }) => left.has(id)), before);
  // Whoever has one of them open still sees the person, or the amount from before.
  await raiseVersions(tx, [...new Set([...changed.map(({ id }) => id), ...leftovers])]);
  const byHand = changed.filter(({ sharesByHand }) => sharesByHand);
  await split(tx, [...byHand, ...kept.filter(isAutomatic)].map((dish) => less.get(dish.id) ?? dish));
}

type Seats = Map<string, { people: number; planned: number }>;

/** For how many these dishes are, and how many servings are planned of them for another day. */
async function seatsOf(tx: Transaction, dishes: MealRow[]): Promise<Seats> {
  if (dishes.length === 0) return new Map();
  const ids = dishes.map(({ id }) => id);
  const eaters = await tx
    .select({ mealId: mealShare.mealId, count: sql<number>`count(*)::int` })
    .from(mealShare)
    .where(inArray(mealShare.mealId, ids))
    .groupBy(mealShare.mealId);
  const countOf = new Map(eaters.map(({ mealId, count }) => [mealId, count]));
  const takenOf = await takenFrom(tx, ids);
  return new Map(
    dishes.map(({ id, guests, servingsToCook }) => [
      id, { people: (countOf.get(id) ?? 0) + guests!, planned: plannedServings(takenOf.get(id) ?? 0, servingsToCook!) },
    ]),
  );
}

/** Somebody has left these locked dishes. Returns those of which less is cooked now, and the IDs of what is planned of them. */
async function cookForTheOthers(tx: Transaction, dishes: MealRow[], before: Seats): Promise<{ less: Map<string, MealRow>; leftovers: string[] }> {
  const after = await seatsOf(tx, dishes);
  const less = new Map<string, MealRow>();
  const leftovers: string[] = [];
  for (const dish of dishes) {
    const servingsToCook = cookedFor({ ...before.get(dish.id)!, cooked: dish.servingsToCook!, isByHand: dish.sharesByHand! }, after.get(dish.id)!);
    if (servingsToCook === dish.servingsToCook) continue;
    const { rows = [] } = await sharesInServings(tx, dish, servingsToCook);
    await tx.update(plannedMeal).set({ servingsToCook }).where(eq(plannedMeal.id, dish.id));
    await updateShares(tx, rows);
    leftovers.push(...rows.map(({ mealId }) => mealId));
    less.set(dish.id, { ...dish, servingsToCook });
  }
  return { less, leftovers };
}

/** Divides those of these locked dishes again that follow the goals, for example if less of them has to be left over. */
export async function splitAutomatic(tx: Transaction, dishes: MealRow[]): Promise<void> {
  await split(tx, dishes.filter((dish) => isComing(dish) && isAutomatic(dish)));
}

/** Whoever has one of these locked meals open is told that it has changed. */
export async function raiseVersions(tx: Transaction, mealIds: string[]): Promise<void> {
  await tx
    .update(plannedMeal)
    .set({ version: sql`${plannedMeal.version} + 1` })
    .where(inArray(plannedMeal.id, mealIds));
}

const isComing = ({ status, date }: MealRow) => status === "planned" && date >= todayInZurich();
const isAutomatic = ({ sharesByHand }: MealRow) => sharesByHand === false;

/**
 * Locks what this person eats from today on, and the dishes that their leftovers are from. Callers hold the
 * lock of the person, so nobody can add another meal. Everything else about a meal may be changing right
 * now, so it can only be checked on the locked rows: a condition here would not wait for that change.
 */
function lockMealsOf(tx: Transaction, householdId: string, personId: string): Promise<MealRow[]> {
  const eaten = tx
    .select({ id: plannedMeal.id, sourceMealId: plannedMeal.sourceMealId })
    .from(plannedMeal)
    .innerJoin(mealShare, eq(mealShare.mealId, plannedMeal.id))
    .where(and(eq(mealShare.personId, personId), gte(plannedMeal.date, todayInZurich())))
    .as("eaten");
  const isEaten = inArray(plannedMeal.id, tx.select({ id: eaten.id }).from(eaten));
  const isSource = inArray(plannedMeal.id, tx.select({ id: eaten.sourceMealId }).from(eaten));
  return tx
    .select()
    .from(plannedMeal)
    .where(and(eq(plannedMeal.householdId, householdId), or(isEaten, isSource)))
    .orderBy(sql`${plannedMeal.type} = 'leftover'`, asc(plannedMeal.id))
    .for("no key update");
}

/**
 * Reads the goals only now that the dishes are locked, so that of two changes at once the last sees both. Who
 * ate how much of a dish that is over, relative to the others, does not depend on the goals any more.
 */
async function split(tx: Transaction, dishes: MealRow[]): Promise<void> {
  if (dishes.length === 0) return;
  const ids = dishes.map(({ id }) => id);
  const eaters = await tx
    .select({ mealId: mealShare.mealId, personId: mealShare.personId, share: mealShare.share, kcalGoal: person.goalKcal })
    .from(mealShare)
    .innerJoin(person, eq(person.id, mealShare.personId))
    .where(inArray(mealShare.mealId, ids));
  const eatersOf = Map.groupBy(eaters, ({ mealId }) => mealId);
  const takenOf = await takenFrom(tx, ids);
  const now = new Date();
  const portions = dishes.map((dish) => {
    const seated = eatersOf.get(dish.id) ?? [];
    const suggested = suggestShares({ eaters: seated, guests: dish.guests!, servingsToCook: dish.servingsToCook! });
    // Leftovers that somebody has planned stay, even if another split would leave less.
    const divided = keepLeftovers(suggested, takenOf.get(dish.id) ?? 0);
    const eaten = isOver(dish, now) ? splitOf(dish, seated) : null;
    return { mealId: dish.id, ...(eaten ? withLeftoverShare(eaten, divided.leftoverShare) : divided) };
  });
  const shares = portions.flatMap(({ mealId, shares }) =>
    Object.entries(shares).map(([personId, share]) => ({ mealId, personId, share })),
  );
  // One statement for all dishes: every new goal comes by here.
  await tx
    .update(plannedMeal)
    .set({ guestShare: sql`new."guestShare"`, leftoverShare: sql`new."leftoverShare"`, sharesByHand: false })
    .from(sql`jsonb_to_recordset(${JSON.stringify(portions)}::jsonb) as new("mealId" uuid, "guestShare" int, "leftoverShare" int)`)
    .where(eq(plannedMeal.id, sql`new."mealId"`));
  await updateShares(tx, shares);
}

/** As it is stored. Null if it does not add up, as somebody was taken out, or if nobody got anything. */
function splitOf({ guestShare, leftoverShare }: MealRow, eaters: { personId: string; share: number | null }[]): Portions<Record<string, number>> | null {
  const eaten = eaters.reduce((sum, { share }) => sum + share!, guestShare!);
  if (eaten === 0 || eaten + leftoverShare! !== WHOLE) return null;
  return { shares: Object.fromEntries(eaters.map(({ personId, share }) => [personId, share!])), guestShare: guestShare!, leftoverShare: leftoverShare! };
}

/** What is planned of these dishes for another day, as a share. */
async function takenFrom(tx: Transaction, dishIds: string[]): Promise<Map<string | null, number>> {
  const taken = await tx
    .select({ mealId: plannedMeal.sourceMealId, share: sql<number>`sum(${mealShare.share})::int` })
    .from(plannedMeal)
    .innerJoin(mealShare, eq(mealShare.mealId, plannedMeal.id))
    .where(and(inArray(plannedMeal.sourceMealId, dishIds), isTaking))
    .groupBy(plannedMeal.sourceMealId);
  return new Map(taken.map(({ mealId, share }) => [mealId, share]));
}

export type ShareRow = { mealId: string; personId: string; share: number };

/** Of locked meals, for people who eat them already. */
export async function updateShares(tx: Transaction, shares: ShareRow[]): Promise<void> {
  await tx
    .update(mealShare)
    .set({ share: sql`new.share` })
    .from(sql`jsonb_to_recordset(${JSON.stringify(shares)}::jsonb) as new("mealId" uuid, "personId" uuid, share int)`)
    .where(and(eq(mealShare.mealId, sql`new."mealId"`), eq(mealShare.personId, sql`new."personId"`)));
}

/**
 * What is planned of a dish, in as many servings as before. Nothing if as much is cooked, or if the meal was no
 * dish. `taken` is without the skipped ones, which only keep their servings in case they come back.
 */
export async function sharesInServings(tx: Transaction, stored: MealRow, servingsToCook: number): Promise<{ rows?: ShareRow[]; taken?: number }> {
  if (stored.servingsToCook === null || stored.servingsToCook === servingsToCook) return {};
  const from = stored.servingsToCook;
  const all = await tx
    .select({ mealId: mealShare.mealId, personId: mealShare.personId, share: mealShare.share, status: plannedMeal.status })
    .from(mealShare)
    .innerJoin(plannedMeal, eq(plannedMeal.id, mealShare.mealId))
    .where(eq(plannedMeal.sourceMealId, stored.id))
    .orderBy(asc(mealShare.mealId), asc(mealShare.personId));
  if (all.length === 0) return {};
  const inServings = (some: typeof all): ShareRow[] => {
    const shares = keepServings(some.map(({ share }) => share!), from, servingsToCook);
    return some.map(({ mealId, personId }, i) => ({ mealId, personId, share: shares[i]! }));
  };
  const { skipped = [], counted = [] } = Object.groupBy(all, ({ status }) => (status === "skipped" ? "skipped" : "counted"));
  const planned = inServings(counted);
  // Nobody can eat more than the whole dish.
  const kept = inServings(skipped).map((row) => ({ ...row, share: Math.min(row.share, WHOLE) }));
  return { rows: [...planned, ...kept], taken: planned.reduce((sum, { share }) => sum + share, 0) };
}
