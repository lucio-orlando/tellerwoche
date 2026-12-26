import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { COOKED, cookedFormOf } from "@/domain/cooked-food";
import type { Cooked } from "@/domain/doubts";
import type { Transaction } from "./session";

const isCooked = sql<boolean>`coalesce(${food.sourceName} ~ ${COOKED}, false)`;

/** Which of these foods are also eaten cooked, by ID. They have to be foods that the household can see. */
export async function findCookedForms(ids: string[], executor: Pick<typeof db, "select"> = db): Promise<Map<string, Cooked>> {
  if (ids.length === 0) return new Map();
  const { id, sourceName, section, kcal, carbs } = food;
  const rows = await executor
    .select({ id, sourceName, section, per100g: { kcal, carbs }, isCooked })
    .from(food)
    .where(or(inArray(id, ids), isCooked))
    .orderBy(food.sourceId);
  const cookedFoods = rows.filter((row) => row.isCooked);
  return new Map(
    rows.filter((row) => ids.includes(row.id)).flatMap((row) => {
      const cooked = cookedFormOf(row, cookedFoods);
      return cooked ? [[row.id, cooked] as const] : [];
    }),
  );
}

export async function isCookedFood(id: string, tx: Transaction): Promise<boolean> {
  return (await tx.select({ id: food.id }).from(food).where(and(eq(food.id, id), isCooked))).length > 0;
}
