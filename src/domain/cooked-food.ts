import type { Section } from "./food";
import type { Macros } from "./nutrition";
import type { Cooked } from "./doubts";

/** A food as the Swiss database names it: "Reis poliert, trocken". Null for one that a household has added. */
export type NamedFood = { id: string; sourceName: string | null; section: Section; per100g: Pick<Macros, "kcal" | "carbs"> };

/** Also understood by the database. */
export const COOKED = "(?<!un)(?:gekocht|gedämpft|gedünstet|gebraten|gebacken|geschmort|geröstet)";
const IS_COOKED = new RegExp(COOKED);
/** Ready to eat as it is, so it is no wonder if it is cold. */
const IS_READY = /geräuchert|Konserve|eingelegt|aufgewärmt|zubereitet/;
/** How it is sold or cooked, but not what it is. */
const FORM = /\([^)]*\)|roh|trocken|getrocknet|(?:fest)?gekocht|(?:im|in) Salzwasser/g;

/** Foods with as much starch as this are dry, even if the database has no cooked one. */
const DRY_CARBS = 45;

/** Whether a food is also eaten cooked, which its cold or warm form then is. Null for all others. */
export function cookedFormOf(food: NamedFood, cookedFoods: NamedFood[]): Cooked | null {
  const name = food.sourceName ?? "";
  if (IS_COOKED.test(name) || IS_READY.test(name)) return null;
  const related = cookedFoods.filter((other) => name !== "" && kindOf(other) === kindOf(food));
  // Only what takes up water is sure to be another food when it is boiled.
  const boiled = related.find((other) => varietyOf(other) === varietyOf(food) && other.per100g.kcal < food.per100g.kcal / 2);
  if (boiled) return { boiledId: boiled.id };
  const isDry = food.section === "vorrat" && food.per100g.carbs >= DRY_CARBS;
  return related.length > 0 || isDry ? { boiledId: null } : null;
}

/** "Reis poliert" for "Reis poliert, trocken" */
const kindOf = ({ sourceName }: NamedFood) => sourceName?.split(/[,(]/)[0]!.trim();
/** "Linse, ganz" for "Linse, ganz, getrocknet" and "Linse, ganz, gekocht (ohne Zugabe von Fett und Salz)" */
const varietyOf = ({ sourceName }: NamedFood) =>
  sourceName?.replace(FORM, "").split(",").map((part) => part.trim()).filter(Boolean).join(", ");
