import { and, eq, isNull } from "drizzle-orm";
import { person } from "@/db/schema/people";
import type { Macros } from "@/domain/nutrition";
import type { MemberCtx } from "./ctx";

// For people.ts and for logins.ts and access-tokens.ts, which cannot import that one because it imports them.

/** What a person aims for each day. Every goal can be left out. */
export type Goals = { [K in keyof Macros]: number | null };

export const goalsOf = ({ goalKcal, goalProtein, goalFat, goalCarbs }: typeof person.$inferSelect): Goals => ({
  kcal: goalKcal,
  protein: goalProtein,
  fat: goalFat,
  carbs: goalCarbs,
});

export const columnsOf = ({ kcal, protein, fat, carbs }: Goals) => ({
  goalKcal: kcal,
  goalProtein: protein,
  goalFat: fat,
  goalCarbs: carbs,
});

export const NO_GOALS = columnsOf({ kcal: null, protein: null, fat: null, carbs: null });

/** A person of this household who has not been removed. */
export const inHousehold = (ctx: MemberCtx, personId: string) =>
  and(eq(person.id, personId), eq(person.householdId, ctx.householdId), isNull(person.removedAt));
