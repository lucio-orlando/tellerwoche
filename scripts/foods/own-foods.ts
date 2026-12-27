import type { SourceFood } from "./read-source";
import type { Decision, Decisions } from "./words";

type Words = Pick<Decision, "same" | "suggest" | "search">;

/** What the source does not have, see data/own-foods.json. The numbers are below 0, which the source never uses. */
export type OwnFoods = {
  /** Spices, dried herbs and raising agents, used in amounts that hold next to no energy. They count as 0. */
  spices: ({ id: number; name: string } & Words)[];
  /**
   * Foods with the values of one in the source, which `like` and `source` name: they only weigh something else, or
   * the source has them in another form. A `note` says why they are the same where that is not obvious.
   */
  varieties: ({ id: number; like: number; source: string; name: string; note?: string } & Words)[];
};
export const NO_OWN_FOODS: OwnFoods = { spices: [], varieties: [] };

export const SPICE_CATEGORY = "Gewürze";

/** The same form as the foods of the source, so that everything after this treats them alike. */
export function addOwnFoods(foods: SourceFood[], decisions: Decisions, own: OwnFoods) {
  const ids = [...own.spices, ...own.varieties].map(({ id }) => id);
  if (ids.some((id) => id >= 0)) throw new Error("The numbers of our own foods have to be below 0");
  if (new Set(ids).size < ids.length) throw new Error("A number of our own foods is used twice");

  const spices = own.spices.map(({ id, name }): SourceFood => ({
    id, name, synonyms: [], category: SPICE_CATEGORY, density: null, per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0 },
    extras: { fibre: 0, saturatedFat: 0 },
  }));
  const varieties = own.varieties.map(({ id, like, name }): SourceFood => ({
    ...foods.find((food) => food.id === like)!, id, name, synonyms: [],
  }));
  const decided = [...own.spices, ...own.varieties].map(({ id, name, same, suggest, search }) => [
    id, { source: name, name, same, suggest, search },
  ]);
  return {
    foods: [...foods, ...spices, ...varieties],
    decisions: { ...decisions, ...Object.fromEntries(decided) } as Decisions,
  };
}
