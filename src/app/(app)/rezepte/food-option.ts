import { fullNameOf } from "@/domain/wording";
import type { WeighedFood } from "@/server/foods";

/** A food on offer in the review, with all that the browser needs to weigh it. */
export type FoodOption = Pick<WeighedFood, "id" | "name" | "per100g" | "portions"> & {
  /** Helps to choose between similar foods, see `fullNameOf`. */
  fullName: string | null;
};

export const toOption = ({ id, name, sourceName, per100g, portions }: WeighedFood): FoodOption => ({
  id, name, fullName: fullNameOf(name, sourceName), per100g, portions,
});
