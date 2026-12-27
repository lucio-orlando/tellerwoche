import { type Section, SECTIONS } from "@/domain/food";
import type { Macros } from "@/domain/nutrition";
import type { Extras } from "@/domain/strengths";
import { questionOf, readAnswer, sureOf } from "./food-values";
import { text } from "./form-state";
import { decimalNumber } from "./typed-number";

const NAMES = ["name", "section", "kcal", "protein", "fat", "carbs", "fibre", "saturatedFat", "isProduce"] as const;

/** An own food as somebody has typed it, and the question that nobody has answered yet. The server checks the rest. */
export function readFood(form: FormData) {
  const values = Object.fromEntries(NAMES.map((name) => [name, text(form, name)])) as Record<(typeof NAMES)[number], string>;
  // An empty field is not known, which must not count as 0.
  const amount = (name: keyof Macros) => decimalNumber(values[name]) ?? Number.NaN;
  const per100g: Macros = { kcal: amount("kcal"), protein: amount("protein"), fat: amount("fat"), carbs: amount("carbs") };
  // These two are known to be unknown then.
  const extras: Extras = { fibre: decimalNumber(values.fibre), saturatedFat: decimalNumber(values.saturatedFat) };
  const section: Section = SECTIONS.find((known) => known === values.section) ?? "sonstiges";
  const question = text(form, "sure") === sureOf(values) ? null : questionOf(per100g);
  return { values, food: { name: values.name, section, per100g, extras, isProduce: readAnswer(values.isProduce) }, question };
}
