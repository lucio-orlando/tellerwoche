import { roundPortion } from "@/domain/dividing";
import { writeAmount } from "@/i18n/amount";
import type { I18n } from "@/i18n/client";
import { fill, formatList, formatNumber, plural } from "@/i18n/format";
import type { Occasion } from "@/server/meal-choices";
import { dayName, type Meal, type Person } from "./week-data";

// How the week puts numbers and people into words, wherever they appear.

/** With {amount}, the way people say it: "½ Portion", "1¼ Portionen". */
export function portions(forms: { one: string; other: string }, servings: number, { locale }: I18n): string {
  const rounded = roundPortion(servings);
  const amount = writeAmount({ min: rounded, max: rounded }, locale) || "0";
  return fill(rounded > 0 && rounded <= 1 ? forms.one : forms.other, { amount, count: amount });
}

export const whole = (value: number, { locale }: Pick<I18n, "locale">) => formatNumber(value, locale, { maximumFractionDigits: 0 });

/** "mind." in front as soon as something is missing, so that no number looks complete that is not. */
export const known = (value: number, isComplete: boolean, i18n: I18n) =>
  isComplete ? whole(value, i18n) : fill(i18n.t.week.atLeast, { amount: whole(value, i18n) });

export function whenText({ date, slot }: Occasion, i18n: I18n): string {
  const name = i18n.t.slots[slot];
  // After a comma, only German keeps the capital letter.
  return `${dayName(date, i18n)}, ${i18n.locale === "de-CH" ? name : name.toLowerCase()}`;
}

export const occasionsText = (occasions: Occasion[], i18n: I18n) =>
  formatList(occasions.map((occasion) => whenText(occasion, i18n)), i18n.locale);

export const nameOf = ({ name, isRemoved }: Person, { t }: I18n) => (isRemoved ? fill(t.week.formerly, { name }) : name);

const MAX_NAMES = 3;

/** Who eats, as short as it can be said. Nothing in a household of one, where it goes without saying. */
export function eatersText(meal: Meal, people: Person[], i18n: I18n): string {
  const { t, locale } = i18n;
  const members = people.filter(({ isRemoved }) => !isRemoved);
  const eats = new Set(meal.eaters.map(({ personId }) => personId));
  const eaters = people.filter(({ id }) => eats.has(id));
  const absent = members.filter(({ id }) => !eats.has(id));
  const guests = meal.type === "recipe" ? meal.guests : 0;
  const inWords = () => {
    if (eaters.length === 0) return guests > 0 ? "" : t.week.aheadOnly;
    const isEverybody = absent.length === 0 && eaters.length === members.length;
    if (isEverybody) return members.length > 1 ? t.week.everyone : "";
    if (absent.length === 1 && eaters.length === members.length - 1 && members.length > MAX_NAMES) {
      return fill(t.week.without, { name: absent[0]!.name });
    }
    if (eaters.length <= MAX_NAMES) return formatList(eaters.map((person) => nameOf(person, i18n)), locale);
    return plural(t.week.people, eaters.length, locale);
  };
  return [inWords(), guests > 0 && plural(t.week.guests, guests, locale)].filter(Boolean).join(" · ");
}
