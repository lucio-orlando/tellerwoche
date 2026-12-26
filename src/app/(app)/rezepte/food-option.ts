import type { WeighedFood } from "@/server/foods";

/** A food on offer in the review, with all that the browser needs to weigh it. */
export type FoodOption = Pick<WeighedFood, "id" | "name" | "per100g" | "portions">;

export const toOption = ({ id, name, per100g, portions }: WeighedFood): FoodOption => ({ id, name, per100g, portions });
