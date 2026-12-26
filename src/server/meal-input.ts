import { z } from "zod";
import { addDays, todayInZurich } from "@/domain/dates";
import { type Slot, SLOTS } from "@/domain/meal";
import { validateShares, WHOLE } from "@/domain/portions";
import { idInput } from "./ids";
import { oneLine } from "./input";

// What a person can plan. Shares are basis points of everything that is cooked.

const MAX_PEOPLE = 100;
const MAX_GRAMS = 10_000;
const MAX_NOTE = 200;
/** A plan further away is a typing mistake. */
const PLANNED_DAYS = 366;

/** A real day, not further away from today than this. */
export const dayWithin = (days: number) =>
  z.iso.date({ abort: true }).refine((date) => {
    const today = todayInZurich();
    return date >= addDays(today, -days) && date <= addDays(today, days);
  });
const place = { date: dayWithin(PLANNED_DAYS), slot: z.enum(SLOTS) };
const eatersInput = z.array(idInput).max(MAX_PEOPLE).transform((ids) => [...new Set(ids)]);
const share = z.int().min(0).max(WHOLE);
const somebody = (byPerson: Record<string, number>) => Object.keys(byPerson).length > 0;

/** Who eats a dish, and how much of it is cooked. */
export const tableInput = z.object({
  // The shares are calculated in hundredths of a serving.
  servingsToCook: z.number().positive().max(1000).multipleOf(0.01),
  eaters: eatersInput,
  guests: z.int().min(0).max(MAX_PEOPLE),
});
const recipeInput = z
  .object({
    ...place,
    ...tableInput.shape,
    type: z.literal("recipe"),
    recipeId: idInput,
    manualShares: z.object({ shares: z.record(idInput, share), guestShare: share, leftoverShare: share }).optional(),
  })
  .refine(({ eaters, guests }) => eaters.length + guests <= MAX_PEOPLE, { path: ["guests"] })
  .refine(
    ({ eaters, guests, manualShares }) => {
      if (!manualShares) return true;
      const { shares, guestShare } = manualShares;
      const isForEaters = Object.keys(shares).length === eaters.length && eaters.every((id) => id in shares);
      const isTotalWhole = validateShares({ ...manualShares, shares: Object.values(shares) });
      return isForEaters && isTotalWhole && (guests > 0 || guestShare === 0);
    },
    { path: ["manualShares"] },
  );
const foodInput = z.object({
  ...place,
  type: z.literal("food"),
  foodId: idInput,
  gramsByPerson: z.record(idInput, z.number().positive().max(MAX_GRAMS)).refine(somebody),
});
const leftoverInput = z.object({
  ...place,
  type: z.literal("leftover"),
  sourceMealId: idInput,
  shares: z.record(idInput, share.min(1)).refine(somebody),
});
const noteInput = z.object({ ...place, type: z.literal("note"), text: oneLine(MAX_NOTE), eaters: eatersInput });
export const mealInput = z.discriminatedUnion("type", [recipeInput, foodInput, leftoverInput, noteInput]);

export type Meal = z.infer<typeof mealInput>;
export type MealOf<T extends Meal["type"]> = Extract<Meal, { type: T }>;

/** With an ID, it changes that meal and needs the version that the change is based on. */
export type MealInput = { id?: string; version?: number; date: string; slot: Slot } & (
  | {
      type: "recipe";
      recipeId: string;
      servingsToCook: number;
      eaters: string[];
      guests: number;
      /** Without them, the app splits the dish by goals, and again whenever a goal changes. */
      manualShares?: { shares: Record<string, number>; guestShare: number; leftoverShare: number };
    }
  | { type: "food"; foodId: string; gramsByPerson: Record<string, number> }
  | { type: "leftover"; sourceMealId: string; shares: Record<string, number> }
  | { type: "note"; text: string; eaters: string[] }
);
