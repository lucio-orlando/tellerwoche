import { CATEGORIES, type Category } from "@/domain/strengths";

/** What somebody wants to see in the list of recipes. */
export type Wanted = {
  search: string;
  /** Only recipes with what is at home. */
  isAtHome: boolean;
  /** By which they are ranked. Without one, the newest come first. */
  category: Category | null;
};

const NAMES: Record<Category, string> = {
  protein: "protein", fibre: "ballaststoffe", produce: "gemuese", saturatedFat: "gesaettigte-fette", kcal: "kalorien",
};

export const nameOf = (category: Category): string => NAMES[category];
/** From the name in the address, which anybody can type. */
export const categoryOf = (name: unknown): Category | null => CATEGORIES.find((category) => NAMES[category] === name) ?? null;

export function addressOf({ search, isAtHome, category }: Wanted): string {
  const query = new URLSearchParams({ ...(category && { nach: NAMES[category] }), ...(isAtHome && { da: "1" }), ...(search && { suche: search }) });
  return query.size > 0 ? `/rezepte?${query}` : "/rezepte";
}
