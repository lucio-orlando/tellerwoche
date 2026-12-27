import { and, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Reader, type Transaction } from "@/db/client";
import { food, foodName, foodPref, foodTerm } from "@/db/schema/foods";
import { plannedMeal } from "@/db/schema/plan";
import { product, productScan } from "@/db/schema/products";
import { recipeIngredient } from "@/db/schema/recipes";
import { shoppingItem } from "@/db/schema/shopping";
import { stockChange } from "@/db/schema/stock";
import { changeContents } from "./change-contents";
import type { MemberCtx } from "./ctx";
import { ConflictError, NotFoundError } from "./errors";
import { foodInput, getFoods, lockFoods, type NewFood, ownTerms } from "./foods";
import { idInput } from "./ids";
import { changeList } from "./list-change";

// The foods that a household has typed in. Those of the Swiss database are the same for everybody and stay as they are.

/** A recipe, a meal, a product, the stock or a list still says something about this food. */
export class FoodInUseError extends Error {
  constructor() {
    super("The food is used");
  }
}

/** `isProduce` is what somebody has said, and not what follows from the section. */
export type OwnFoodView = Required<NewFood> & {
  id: string;
  version: number;
  /** Then it cannot be removed. */
  isUsed: boolean;
};

const changeInput = foodInput.safeExtend({ id: idInput, version: z.int().min(1) });

const isOwn = (ctx: MemberCtx, id: string) => and(eq(food.id, id), eq(food.householdId, ctx.householdId));

const USED_BY = [recipeIngredient, plannedMeal, product, productScan, stockChange, shoppingItem];
/** Also by an archived recipe, a closed list or an entry that was undone, as all of these can still be looked at. */
const isUsed = sql<boolean>`${or(...USED_BY.map((table) => sql`exists (select from ${table} where ${table.foodId} = ${food.id})`))}`;

/** All of them by name. */
export async function getOwnFoods(ctx: MemberCtx): Promise<OwnFoodView[]> {
  const rows = await db.select({ id: food.id, version: food.version, isProduce: food.isProduce, isUsed }).from(food).where(eq(food.householdId, ctx.householdId));
  const views = await getFoods(ctx, rows.map(({ id }) => id));
  return rows
    .flatMap((row) => {
      // Somebody can have removed it in between.
      const view = views.get(row.id);
      return view ? [{ ...row, name: view.name, section: view.section, per100g: view.per100g, extras: view.extras }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name, ctx.language) || a.id.localeCompare(b.id));
}

/**
 * Corrects a food for all recipes and planned meals. What was eaten before keeps its figures, see `changeContents`.
 * `version` is the one on the screen: if somebody else has corrected the food since, this is a `ConflictError`.
 */
export async function changeOwnFood(
  ctx: MemberCtx,
  input: Required<NewFood> & { id: string; version: number },
): Promise<void> {
  const { id, version, name, section, per100g, extras, isProduce } = changeInput.parse(input);
  await assertOwn(db, ctx, id);
  await changeContents(ctx, async (tx) => {
    await assertOwn(tx, ctx, id);
    await lockFoods(tx, ctx, [id]);
    const shown = (await getFoods(ctx, [id], tx)).get(id)!.name;
    const changed = await tx
      .update(food)
      .set({ name, section, ...per100g, ...extras, isProduce, version: version + 1 })
      .where(and(isOwn(ctx, id), eq(food.version, version)))
      .returning({ id: food.id });
    if (changed.length === 0) throw new ConflictError();
    await tx.update(foodPref).set({ displayName: null, section: null }).where(and(eq(foodPref.householdId, ctx.householdId), eq(foodPref.foodId, id)));
    // A name that was wrong must not find it any longer, nor what somebody has said on a line about that name.
    await tx.delete(foodTerm).where(eq(foodTerm.foodId, id));
    if (name !== shown) await tx.delete(foodName).where(and(eq(foodName.householdId, ctx.householdId), eq(foodName.foodId, id)));
    await tx.insert(foodTerm).values(ownTerms(ctx, id, [name]));
  });
}

/** Removes a food for good, if nothing uses it. */
export async function removeOwnFood(ctx: MemberCtx, foodId: string): Promise<void> {
  const id = idInput.parse(foodId);
  await assertOwn(db, ctx, id);
  await changeList(ctx, async (tx) => {
    await lockFoods(tx, ctx, [id]);
    // Waits for a new recipe or product with it, which do not wait for the list. They are only seen after that.
    await tx.select({ id: food.id }).from(food).where(isOwn(ctx, id)).for("update");
    const [found] = await tx.select({ isUsed }).from(food).where(isOwn(ctx, id));
    if (!found) throw new NotFoundError();
    if (found.isUsed) throw new FoodInUseError();
    await tx.delete(food).where(isOwn(ctx, id));
  });
}

async function assertOwn(reader: Reader | Transaction, ctx: MemberCtx, id: string): Promise<void> {
  const [found] = await reader.select({ id: food.id }).from(food).where(isOwn(ctx, id));
  if (!found) throw new NotFoundError();
}
