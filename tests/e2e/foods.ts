import { LOCALES } from "@/i18n/locale";
import { type Messages, messages } from "@/messages";
import data from "../../data/foods.json" with { type: "json" };

/** What the app calls one of its foods in the language of these texts. The tests know them by their German names. */
export function foodIn(t: Messages, name: string): string {
  const { names } = data.foods.find((food) => food.name === name)!;
  const locale = LOCALES.find((known) => messages[known] === t)!;
  return locale === "de-CH" ? name : names[locale];
}
