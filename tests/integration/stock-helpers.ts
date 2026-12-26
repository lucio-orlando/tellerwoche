import { asc, eq } from "drizzle-orm";
import { vi } from "vitest";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { stockChange } from "@/db/schema/stock";
import { timeInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { createFood } from "@/server/foods";
import { getStock } from "@/server/stock";
import { grams, newDish, newHousehold, newPerson } from "./plan-helpers";

/** Sets the clock of the app to a time in Zurich. */
export function clock(date: string, time: string): Date {
  const now = timeInZurich(date, time);
  vi.setSystemTime(now);
  return now;
}

/** The ledger as it is stored, in the order in which it was written. */
export const ledgerOf = (ctx: MemberCtx) =>
  db.select().from(stockChange).where(eq(stockChange.householdId, ctx.householdId)).orderBy(asc(stockChange.seq));

export async function gramsOf(ctx: MemberCtx, foodId: string): Promise<number> {
  return (await getStock(ctx, [foodId])).get(foodId)!.grams;
}

/** Without going through the app, which would settle the meal first. */
export async function storedMeal(id: string) {
  const [found] = await db.select().from(plannedMeal).where(eq(plannedMeal.id, id));
  return found;
}

/** A household of two with rice, chicken and a dish of 200 g and 400 g for two people, 1140 kcal in all. */
export async function newKitchen() {
  const home = await newHousehold("Anna");
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  const rice = await createFood(home, { name: "Reis", section: "vorrat", per100g });
  const chicken = await createFood(home, {
    name: "Poulet", section: "fleisch_fisch", per100g: { kcal: 110, protein: 23, fat: 2, carbs: 0 },
  });
  const dish = await newDish(home, [grams(200, rice), grams(400, chicken)]);
  return { home, anna: home.personId, beat: await newPerson(home, "Beat"), rice, chicken, dish };
}
