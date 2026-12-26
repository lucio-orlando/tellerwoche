import { and, asc, eq, inArray, ne, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, type Reader, type Transaction } from "@/db/client";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { addDays, daysOf, mondayOf, todayInZurich } from "@/domain/dates";
import { dayTotalOf } from "@/domain/meal";
import type { Total } from "@/domain/nutrition";
import type { PlannedLine } from "@/domain/planned";
import type { MemberCtx } from "./ctx";
import { HasLeftoversError, isSameMeal, LeftoverMovedError, leftoversOf, type Parts, planLeftover, planRecipe, type StoredMeal } from "./dishes";
import { ConflictError, NotFoundError } from "./errors";
import { visibleFood } from "./foods";
import { existing, versioned } from "./input";
import { changeList } from "./list-change";
import { dayWithin, type Meal, type MealInput, mealInput } from "./meal-input";
import { settlePastMeals } from "./meal-settling";
import { type Eater, lockEaters, raiseVersions, splitAutomatic, updateShares } from "./meal-shares";
import { listEveryone, type PersonView } from "./people";
import { figuresOf, linesOf, loadMeals, type MealRow, type MealView, viewOf } from "./planned-meals";

export { HasLeftoversError, LeftoverTooEarlyError, NoServingsError, NotEnoughLeftError, RecipeArchivedError } from "./dishes";

/** The meal is cooked or skipped, so it is no plan any more. */
export class MealSettledError extends Error {
  constructor() {
    super("The meal is settled");
  }
}

/**
 * Plans a meal, or changes one. Any member may do that for everybody. The screens use `saveNewMeal` and
 * `correctMeal` instead, which also cope with a lost answer and with settled meals. Only tests call this one.
 *
 * Another recipe also changes the leftovers that are planned of the dish, which `MealView.leftovers` lists. If
 * another amount is cooked, they stay as many servings. Whoever was removed from the household can stay with a
 * meal on a past day. Moved to today or later, it is a `NotFoundError` with them, so the screen has to leave
 * them out then.
 */
export async function saveMeal(ctx: MemberCtx, input: MealInput): Promise<string> {
  const meal = mealInput.parse(input);
  const based = versioned.parse(input);
  return changePlan(ctx, eatersOf(meal), async (tx, people) => (await changeMeal(tx, ctx, meal, based, { people, evenIfSettled: false })).id);
}

type People = Awaited<ReturnType<typeof lockEaters>>;

/** The transaction in which meals of these people are changed. They are locked before the shopping list, see user-lock.ts. */
export function changePlan<T>(ctx: MemberCtx, eaters: string[], work: (tx: Transaction, people: People) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const people = await lockEaters(tx, ctx.householdId, eaters);
    return changeList(ctx, () => work(tx, people), tx);
  });
}

type ChangedMeal = {
  id: string;
  /** As it was before. */
  stored: StoredMeal | undefined;
  /** What is planned or eaten of it. */
  leftovers: MealRow[];
  /** Nothing but the day or the slot is different. */
  isOnlyMoved: boolean;
};

/**
 * Everything about saving a meal but its status, and what comes off the stock. The meal and its leftovers
 * are locked afterwards. Part of a `changePlan`.
 */
export async function changeMeal(
  tx: Transaction,
  ctx: MemberCtx,
  meal: Meal,
  based: z.infer<typeof versioned>,
  { people, evenIfSettled, newId }: { people: People; evenIfSettled: boolean; newId?: string },
): Promise<ChangedMeal> {
  // Also the dish that the leftover was from: more is left of that one now.
  const sources = meal.type === "leftover" ? await lockDishes(tx, ctx, either(hasId(meal.sourceMealId), based.id)) : [];
  const stored = based.id ? await lockStored(tx, ctx, based, meal.type === "leftover") : undefined;
  if (stored && stored.status !== "planned" && !evenIfSettled) throw new MealSettledError();
  // Whoever was removed since stays with what they ate, but nothing is planned for them any more.
  const ateBefore = new Set(meal.date < todayInZurich() ? stored?.eaters.map(({ personId }) => personId) : []);
  const canEat = ({ personId, isRemoved }: { personId: string; isRemoved: boolean }) => !isRemoved || ateBefore.has(personId);
  if (people.length < eatersOf(meal).length || !people.every(canEat)) throw new NotFoundError();
  const parts = await partsOf(tx, ctx, meal, { people, sources, stored });
  const id = await writeMeal(tx, ctx, meal, parts, { stored, newId });
  await splitAutomatic(tx, sources);
  const leftovers = stored ? await lockLeftovers(tx, id) : [];
  const isSameDish = meal.type !== "recipe" || meal.recipeId === stored?.recipeId;
  if (parts.leftoverShares) await updateShares(tx, parts.leftoverShares);
  if (parts.leftoverShares || !isSameDish) await raiseVersions(tx, leftovers.map((leftover) => leftover.id));
  return { id, stored, leftovers, isOnlyMoved: stored !== undefined && isSameMeal(stored, meal) };
}

/** Everybody who gets something of it, guests aside. */
export function eatersOf(meal: Meal): string[] {
  if (meal.type === "food") return Object.keys(meal.gramsByPerson);
  return meal.type === "leftover" ? Object.keys(meal.shares) : meal.eaters;
}

async function partsOf(
  tx: Transaction,
  ctx: MemberCtx,
  meal: Meal,
  { people, sources, stored }: { people: Eater[]; sources: MealRow[]; stored: StoredMeal | undefined },
): Promise<Parts> {
  if (meal.type === "leftover") {
    const source = sources.find(({ id }) => id === meal.sourceMealId);
    if (!source) throw new NotFoundError();
    return planLeftover(tx, meal, source, stored);
  }
  if (meal.type === "recipe") return planRecipe(tx, ctx, meal, people, stored);
  const { count } = stored ? await leftoversOf(tx, stored.id) : { count: 0 };
  if (count > 0) throw new HasLeftoversError(count);
  if (meal.type === "note") {
    return { columns: { note: meal.text }, eaters: meal.eaters.map((personId) => ({ personId })) };
  }
  return {
    columns: { foodId: await visibleFood(ctx, meal.foodId, tx) },
    eaters: Object.entries(meal.gramsByPerson).map(([personId, grams]) => ({ personId, grams })),
  };
}

/**
 * Removes a meal for good, with the leftovers of it if that is wanted. A cooked meal was eaten, so what it
 * used stays off the stock. Whoever wants the food back marks the meal as skipped first. `version` is the one
 * that the person has seen: meanwhile, it can have become another meal.
 */
export async function deleteMeal(
  ctx: MemberCtx,
  id: string,
  options: { version: number; withLeftovers: boolean },
): Promise<void> {
  const { id: mealId, version, withLeftovers } = existing.extend({ withLeftovers: z.boolean() }).parse({ ...options, id });
  // A dinner of yesterday was eaten, even if nobody has opened the week since.
  await settlePastMeals(ctx);
  await changeList(ctx, async (tx) => {
    const { meal, sources } = await lockWithSource(tx, ctx, mealId);
    if (meal.version !== version) throw new ConflictError();
    await deleteLeftovers(tx, mealId, { isWanted: withLeftovers });
    await tx.delete(plannedMeal).where(eq(plannedMeal.id, mealId));
    await splitAutomatic(tx, sources);
  });
}

/** Locks a meal, and before it the dish that it is a leftover of. */
export async function lockWithSource(tx: Transaction, ctx: MemberCtx, id: string): Promise<{ meal: MealRow; sources: MealRow[] }> {
  const sources = await lockDishes(tx, ctx, isSourceOf(id));
  const meal = await lockMeal(tx, ownMeal(ctx, id));
  if (!meal) throw new NotFoundError();
  if (meal.sourceMealId && !sources.some((source) => source.id === meal.sourceMealId)) throw new LeftoverMovedError();
  return { meal, sources };
}

/**
 * Removes everything planned from a locked dish, eaten or not. Refused if there is any and that is not
 * wanted. Whoever plans a leftover holds the lock of the dish, so none can be added from here on.
 */
export async function deleteLeftovers(tx: Transaction, dishId: string, { isWanted }: { isWanted: boolean }): Promise<void> {
  const leftovers = await lockLeftovers(tx, dishId);
  if (leftovers.length > 0 && !isWanted) throw new HasLeftoversError(leftovers.length);
  await tx.delete(plannedMeal).where(eq(plannedMeal.sourceMealId, dishId));
}

const hasId = (id: string) => eq(plannedMeal.id, id);
const ownMeal = (ctx: MemberCtx, id: string) => and(hasId(id), eq(plannedMeal.householdId, ctx.householdId));
const isSourceOf = (leftoverId: string) =>
  inArray(plannedMeal.id, db.select({ id: plannedMeal.sourceMealId }).from(plannedMeal).where(hasId(leftoverId)));
const either = (where: SQL, leftoverId: string | undefined) => (leftoverId ? or(where, isSourceOf(leftoverId)) : where);

/** Makes changes to a meal, and to what is left of it, wait for each other. */
async function lockMeal(tx: Transaction, where: SQL | undefined): Promise<MealRow | undefined> {
  const [locked] = await tx.select().from(plannedMeal).where(where).for("no key update");
  return locked;
}

function lockDishes(tx: Transaction, ctx: MemberCtx, where: SQL | undefined): Promise<MealRow[]> {
  return tx
    .select()
    .from(plannedMeal)
    .where(and(eq(plannedMeal.householdId, ctx.householdId), eq(plannedMeal.type, "recipe"), where))
    .orderBy(asc(plannedMeal.id))
    .for("no key update");
}

/** The leftovers of a locked dish, eaten or not. */
function lockLeftovers(tx: Transaction, dishId: string): Promise<MealRow[]> {
  return tx
    .select()
    .from(plannedMeal)
    .where(eq(plannedMeal.sourceMealId, dishId))
    .orderBy(asc(plannedMeal.id))
    .for("no key update");
}

/**
 * The meal that is to be changed. A leftover stays one and nothing else becomes one: the order in which
 * meals are locked depends on it.
 */
async function lockStored(
  tx: Transaction,
  ctx: MemberCtx,
  { id, version }: { id: string; version: number },
  isLeftover: boolean,
): Promise<StoredMeal> {
  const isSameKind = (isLeftover ? eq : ne)(plannedMeal.type, "leftover");
  const stored = await lockMeal(tx, and(ownMeal(ctx, id), isSameKind));
  if (!stored) throw new NotFoundError();
  if (stored.version !== version) throw new ConflictError();
  return { ...stored, eaters: await eatersAt(tx, id) };
}

function eatersAt(reader: Reader, mealId: string): Promise<StoredMeal["eaters"]> {
  const { personId, share, grams } = mealShare;
  return reader.select({ personId, share, grams }).from(mealShare).where(eq(mealShare.mealId, mealId));
}

/**
 * Whether a meal is stored as it was sent, most likely by an earlier try whose answer was lost. One that was
 * skipped is not, as saving it would plan it again.
 */
export async function isStoredAs(ctx: MemberCtx, id: string, meal: Meal): Promise<boolean> {
  const [stored] = await db.select().from(plannedMeal).where(ownMeal(ctx, id));
  if (!stored || stored.status === "skipped" || stored.date !== meal.date || stored.slot !== meal.slot) return false;
  return isSameMeal({ ...stored, eaters: await eatersAt(db, id) }, meal);
}

const EMPTY = {
  recipeId: null, servingsToCook: null, guests: null, guestShare: null, leftoverShare: null, sharesByHand: null,
  foodId: null, sourceMealId: null, note: null,
};

async function writeMeal(
  tx: Transaction,
  { householdId }: MemberCtx,
  { type, date, slot }: Meal,
  { columns, eaters }: Parts,
  { stored, newId }: { stored: StoredMeal | undefined; newId: string | undefined },
): Promise<string> {
  const row = { householdId, type, date, slot, ...EMPTY, ...columns };
  const [saved] = stored
    ? await tx
        .update(plannedMeal)
        // One that was skipped takes place after all, so from here on a leftover counts again.
        .set({ ...row, version: stored.version + 1, status: stored.status === "skipped" ? "planned" : stored.status })
        .where(eq(plannedMeal.id, stored.id))
        .returning({ id: plannedMeal.id })
    : await tx
        .insert(plannedMeal)
        .values({ ...row, id: newId })
        .onConflictDoNothing({ target: plannedMeal.id })
        .returning({ id: plannedMeal.id });
  // With an ID from the browser, there can be such a meal already.
  if (!saved) throw new ConflictError();
  const mealId = saved.id;
  if (stored) await tx.delete(mealShare).where(eq(mealShare.mealId, mealId));
  if (eaters.length > 0) await tx.insert(mealShare).values(eaters.map((eater) => ({ householdId, mealId, ...eater })));
  return mealId;
}

/** `uncounted` meals have no known values, so with one the total is not complete. */
export type DayTotal = { personId: string; total: Total; uncounted: number };

export type WeekView = {
  /** Also those who were removed, as past meals can still name them. */
  people: (PersonView & { isRemoved: boolean })[];
  /**
   * Monday to Sunday. `totals` has nobody whose goals are hidden from the viewer, and removed people only
   * on days on which they eat.
   */
  days: { date: string; meals: MealView[]; totals: DayTotal[] }[];
};

/** Older weeks stay readable. */
const SHOWN_DAYS = 20 * 366;

/** The week that this day belongs to. */
export async function getWeek(ctx: MemberCtx, day: string): Promise<WeekView> {
  const from = mondayOf(dayWithin(SHOWN_DAYS).parse(day));
  const to = addDays(from, 6);
  await settlePastMeals(ctx);
  const meals = await loadMeals(ctx, { from, to });
  // Afterwards, so that whoever eats is among them.
  const people = await listEveryone(ctx);
  const order = new Map(people.map(({ id }, i) => [id, i]));
  const byDay = Map.groupBy(meals, ({ row }) => row.date);
  const days = daysOf(from, to).map((date) => {
    const ofDay = byDay.get(date) ?? [];
    const counted = ofDay.map((meal) => ({ status: meal.row.status, eaters: meal.eaters, figures: figuresOf(meal) }));
    const isShown = ({ id, isRemoved, goalsHidden }: WeekView["people"][number]) =>
      !goalsHidden && (!isRemoved || counted.some(({ eaters }) => eaters.some(({ personId }) => personId === id)));
    return {
      date,
      meals: ofDay.map((meal) => {
        const eaters = meal.eaters.toSorted((a, b) => order.get(a.personId)! - order.get(b.personId)!);
        return viewOf({ ...meal, eaters });
      }),
      totals: people.filter(isShown).map(({ id }) => ({ personId: id, ...dayTotalOf(counted, id) })),
    };
  });
  return { people, days };
}

/**
 * The food for all meals that are still planned on these days, for the shopping list and the stock. Both
 * ends count, and one that is left out is open. Leftovers and notes need no food.
 */
export async function getPlannedLines(
  ctx: MemberCtx,
  range: { from?: string; to?: string },
  reader?: Reader,
): Promise<PlannedLine[]> {
  const meals = await loadMeals(ctx, range, eq(plannedMeal.status, "planned"), reader);
  return meals.flatMap(linesOf);
}
