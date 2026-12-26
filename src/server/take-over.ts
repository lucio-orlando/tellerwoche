import { and, asc, eq, gte, inArray, lt, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { divideLeftover, type Split } from "@/domain/dividing";
import { PLANNED_DAYS } from "@/domain/meal";
import { leftoverAvailable } from "@/domain/portions";
import { chosenOf, type EarlierMeal, type Offer, offersOf, sharesAmong, splitAmong } from "@/domain/taking-over";
import type { MemberCtx } from "./ctx";
import { leftoversOf } from "./dishes";
import { ConflictError } from "./errors";
import { idInput } from "./ids";
import { changeList } from "./list-change";
import { dayWithin, type Meal, mealInput } from "./meal-input";
import { settlePastMeals } from "./meal-settling";
import { splitAutomatic } from "./meal-shares";
import { listPeople } from "./people";
import { changeMeal, changePlan, eatersOf } from "./plan";
import { type LoadedMeal, loadMeals, viewOf } from "./planned-meals";
import type { Reader, Transaction } from "./session";

// Plans the meals of an earlier week again. The rules for what can come along are in src/domain/taking-over.ts.

/** So far back somebody can page. */
const WEEKS_BACK = 8;
/** More than five for every meal of the week. */
export const MAX_TAKEN = 150;

const weekInput = {
  monday: dayWithin(PLANNED_DAYS).refine((day) => day === mondayOf(day)),
  weeksAgo: z.int().min(1).max(WEEKS_BACK),
};
const takenMeals = z
  .array(z.object({ from: idInput, version: z.int().positive(), isBeside: z.boolean(), id: idInput }))
  .min(1)
  .max(MAX_TAKEN)
  .refine((meals) => new Set(meals.map(({ from }) => from)).size === meals.length);
const takeOverInput = z.object({ ...weekInput, meals: takenMeals });

/**
 * `from` is a meal of the earlier week in the `version` that the person has seen. `id` is what it gets, from the
 * browser. `isBeside` says that the person knows that something is planned there already.
 */
export type TakeOverInput = z.input<typeof takeOverInput>;

export type OfferedMeal = Offer & { title: string; version: number };
export type EarlierWeek = {
  weeksAgo: number;
  /** All weeks from which there is something to take, the last one first. */
  weeks: number[];
  /** By day, and then from breakfast to dinner. */
  meals: OfferedMeal[];
};

/** What there was in an earlier week, by default in the last one with meals. Null if there are none in any. */
export async function getEarlierWeek(ctx: MemberCtx, input: { monday: string; weeksAgo?: number }): Promise<EarlierWeek | null> {
  const { monday, weeksAgo: wanted } = z.object({ ...weekInput, weeksAgo: weekInput.weeksAgo.optional() }).parse(input);
  const weeks = await weeksWithMeals(ctx, monday);
  const weeksAgo = wanted ?? weeks[0];
  if (!weeksAgo) return null;
  const members = new Set((await listPeople(ctx)).map(({ id }) => id));
  const { meals, offers } = await readOffers(db, ctx, { monday, weeksAgo, members });
  return {
    weeksAgo,
    weeks,
    meals: meals.map((meal, i) => ({ ...offers[i]!, title: viewOf(meal).title, version: meal.row.version })),
  };
}

const tookPlace = (ctx: MemberCtx, monday: string) =>
  and(
    eq(plannedMeal.householdId, ctx.householdId),
    gte(plannedMeal.date, addDays(monday, -7 * WEEKS_BACK)),
    lt(plannedMeal.date, monday),
    ne(plannedMeal.status, "skipped"),
  );

async function weeksWithMeals(ctx: MemberCtx, monday: string): Promise<number[]> {
  const days = await db.selectDistinct({ date: plannedMeal.date }).from(plannedMeal).where(tookPlace(ctx, monday));
  const mondays = new Set(days.map(({ date }) => mondayOf(date)));
  return Array.from({ length: WEEKS_BACK }, (_, i) => i + 1).filter((weeksAgo) => mondays.has(addDays(monday, -7 * weeksAgo)));
}

/** Whether there is a week that this one could take its meals from. */
export async function hasEarlierMeals(ctx: MemberCtx, monday: string): Promise<boolean> {
  return (await db.select({ id: plannedMeal.id }).from(plannedMeal).where(tookPlace(ctx, monday)).limit(1)).length > 0;
}

type Weeks = { monday: string; weeksAgo: number; members: ReadonlySet<string> };

/** The meals of the earlier week, and beside each what can be done with it. */
async function readOffers(reader: Reader, ctx: MemberCtx, { monday, weeksAgo, members }: Weeks): Promise<{ meals: LoadedMeal[]; offers: Offer[] }> {
  const days = 7 * weeksAgo;
  const from = addDays(monday, -days);
  const meals = await loadMeals(ctx, { from, to: addDays(from, 6) }, undefined, reader);
  const { date, slot, status } = plannedMeal;
  const isInWeek = and(eq(plannedMeal.householdId, ctx.householdId), gte(date, monday), lte(date, addDays(monday, 6)));
  const planned = await reader.select({ date, slot, status }).from(plannedMeal).where(isInWeek);
  return { meals, offers: offersOf(meals.map(earlierMealOf), { days, today: todayInZurich(), members, planned }) };
}

function earlierMealOf({ row, eaters, dish }: LoadedMeal): EarlierMeal {
  const { id, date, slot, status, type } = row;
  const place = { id, date, slot, status };
  if (type === "leftover") return { ...place, type, dishId: row.sourceMealId!, shares: sharesOf(eaters) };
  const personIds = eaters.map(({ personId }) => personId);
  if (type !== "recipe") return { ...place, type, eaters: personIds };
  const { isArchived, servings: recipeServings } = dish!.recipe;
  return {
    ...place, type, eaters: personIds, isArchived, recipeServings, servingsToCook: row.servingsToCook!, guests: row.guests!, byHand: byHandOf(row, eaters),
  };
}

const sharesOf = (eaters: LoadedMeal["eaters"]) => Object.fromEntries(eaters.map(({ personId, share }) => [personId, share!]));
const byHandOf = (row: LoadedMeal["row"], eaters: LoadedMeal["eaters"]): Split | null =>
  row.sharesByHand ? { shares: sharesOf(eaters), guestShare: row.guestShare!, leftoverShare: row.leftoverShare! } : null;

/**
 * Plans these meals of the earlier week again, all or none, and returns their IDs. Whatever is different from
 * what the person has seen is a `ConflictError`: a meal was changed or deleted, cannot come along any more, or
 * somebody has planned something in its place.
 *
 * The same request again, after an answer that was lost, changes nothing and returns the meals that are there.
 */
export async function takeOver(ctx: MemberCtx, input: TakeOverInput): Promise<string[]> {
  const { monday, weeksAgo, meals: wanted } = takeOverInput.parse(input);
  const everybody = (await listPeople(ctx)).map(({ id }) => id);
  return changePlan(ctx, everybody, async (tx, people) => {
    const isWanted = and(eq(plannedMeal.householdId, ctx.householdId), inArray(plannedMeal.id, wanted.map(({ id }) => id)));
    const there = await tx.select({ id: plannedMeal.id }).from(plannedMeal).where(isWanted);
    if (there.length > 0) return there.map(({ id }) => id);

    const present = people.filter(({ isRemoved }) => !isRemoved);
    const members = new Set(present.map(({ personId }) => personId));
    // Nobody can change a meal of the household from here on, as that needs the lock of its list.
    const { meals, offers } = await readOffers(tx, ctx, { monday, weeksAgo, members });
    const wantedOf = new Map(wanted.map((meal) => [meal.from, meal]));
    const versionOf = new Map(meals.map(({ row }) => [row.id, row.version]));
    const chosen = chosenOf(offers, new Set(wantedOf.keys()));
    const isAsSeen = ({ id, isBeside }: Offer) => versionOf.get(id) === wantedOf.get(id)!.version && (!isBeside || wantedOf.get(id)!.isBeside);
    if (chosen.length < wanted.length || !chosen.every(isAsSeen)) throw new ConflictError();

    const newIdOf = (id: string) => wantedOf.get(id)!.id;
    const offerOf = new Map(chosen.map((offer) => [offer.id, offer]));
    const taken = meals.filter(({ row }) => offerOf.has(row.id));
    // A leftover refers to its dish, so that comes first.
    for (const meal of [...taken.filter(({ row }) => row.type !== "leftover"), ...taken.filter(({ row }) => row.type === "leftover")]) {
      const again = mealInput.parse(await plannedAgain(tx, meal, offerOf.get(meal.row.id)!, { members, newIdOf }));
      const eaters = new Set(eatersOf(again));
      await changeMeal(tx, ctx, again, {}, {
        people: present.filter(({ personId }) => eaters.has(personId)), evenIfSettled: false, newId: newIdOf(meal.row.id),
      });
    }
    return wanted.map(({ id }) => id);
  });
}

/** The same meal on its new day, for those who are still here. */
async function plannedAgain(
  tx: Transaction,
  { row, eaters }: LoadedMeal,
  { date, slot }: Offer,
  { members, newIdOf }: { members: ReadonlySet<string>; newIdOf: (id: string) => string },
): Promise<Meal> {
  const present = eaters.filter(({ personId }) => members.has(personId));
  const personIds = present.map(({ personId }) => personId);
  switch (row.type) {
    case "recipe": {
      const byHand = byHandOf(row, eaters);
      return {
        date, slot, type: row.type, recipeId: row.recipeId!, servingsToCook: row.servingsToCook!, guests: row.guests!, eaters: personIds,
        manualShares: byHand ? splitAmong(byHand, members) : undefined,
      };
    }
    case "food":
      return { date, slot, type: row.type, foodId: row.foodId!, gramsByPerson: Object.fromEntries(present.map(({ personId, grams }) => [personId, grams!])) };
    case "leftover": {
      const sourceMealId = newIdOf(row.sourceMealId!);
      // A rounded point can be lacking, as the dish is divided by the goals of today.
      return { date, slot, type: row.type, sourceMealId, shares: divideLeftover(sharesAmong(sharesOf(eaters), members), await leftOf(tx, sourceMealId)) };
    }
    case "note":
      return { date, slot, type: row.type, text: row.note!, eaters: personIds };
  }
}

async function leftOf(tx: Transaction, dishId: string): Promise<number> {
  const [dish] = await tx.select({ leftoverShare: plannedMeal.leftoverShare }).from(plannedMeal).where(eq(plannedMeal.id, dishId));
  return leftoverAvailable(dish!.leftoverShare!, [(await leftoversOf(tx, dishId)).taken]);
}

/**
 * Removes the meals that were taken over, as long as nobody has touched them. One that was changed, cooked or
 * skipped stays, and so does a dish of which something stays that is planned as a leftover.
 */
export async function undoTakeOver(ctx: MemberCtx, mealIds: string[]): Promise<{ removed: number; kept: number }> {
  const ids = z.array(idInput).min(1).max(MAX_TAKEN).parse(mealIds);
  // What was for yesterday was eaten, even if nobody has opened the week since.
  await settlePastMeals(ctx);
  return changeList(ctx, async (tx) => {
    const meals = await tx
      .select()
      .from(plannedMeal)
      .where(and(eq(plannedMeal.householdId, ctx.householdId), inArray(plannedMeal.id, ids)))
      .orderBy(sql`${plannedMeal.type} = 'leftover'`, asc(plannedMeal.id))
      .for("no key update");
    const untouched = new Set(meals.filter(({ version, status }) => version === 1 && status === "planned").map(({ id }) => id));
    const leftovers = await tx
      .select({ id: plannedMeal.id, dishId: plannedMeal.sourceMealId })
      .from(plannedMeal)
      .where(inArray(plannedMeal.sourceMealId, [...untouched]));
    const needed = new Set(leftovers.filter(({ id }) => !untouched.has(id)).map(({ dishId }) => dishId));
    const { gone = [], kept = [] } = Object.groupBy(meals, ({ id }) => (untouched.has(id) && !needed.has(id) ? "gone" : "kept"));
    await tx.delete(plannedMeal).where(inArray(plannedMeal.id, gone.map(({ id }) => id)));
    // Less of them has to be left over now.
    await splitAutomatic(tx, kept.filter(({ type }) => type === "recipe"));
    return { removed: gone.length, kept: kept.length };
  });
}
