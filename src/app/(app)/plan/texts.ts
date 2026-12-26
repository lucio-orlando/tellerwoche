import { addDays, dateOf, mondayOf, weekNumberOf } from "@/domain/dates";
import { roundPortion } from "@/domain/dividing";
import type { MealStatus } from "@/domain/meal";
import type { I18n } from "@/i18n/client";
import { fill, formatDate, formatList, formatNumber, plural } from "@/i18n/format";
import type { When } from "./draft";
import { dayName, type Meal, type Person } from "./week-data";

// How the week puts numbers and people into words, wherever they appear.

/** With {amount}, such as "0.75 Portionen". Fractions are for recipes, as here numbers are compared. */
export function portions(forms: { one: string; other: string }, servings: number, { locale }: I18n): string {
  const rounded = roundPortion(servings);
  const amount = formatNumber(rounded, locale, { maximumFractionDigits: 2 });
  return fill(rounded === 1 ? forms.one : forms.other, { amount, count: amount });
}

export const whole = (value: number, { locale }: Pick<I18n, "locale">) => formatNumber(value, locale, { maximumFractionDigits: 0 });

/**
 * "mind." in front as soon as something is missing, so that no number looks complete that is not. Null where
 * nothing is known at all, as "at least 0" says nothing.
 */
export function known(value: number, isComplete: boolean, i18n: I18n): string | null {
  if (isComplete) return whole(value, i18n);
  return value < 0.5 ? null : fill(i18n.t.week.atLeast, { amount: whole(value, i18n) });
}

type Doubts = { missing: number; uncertain: number; uncounted?: number };

/** Why a number is not the whole truth. Nothing if it is. */
export function doubtsText({ missing, uncertain, uncounted = 0 }: Doubts, { t, locale }: I18n): string {
  return [
    missing > 0 && plural(t.week.missing, missing, locale),
    uncounted > 0 && plural(t.week.uncounted, uncounted, locale),
    uncertain > 0 && plural(t.nutrition.uncertain, uncertain, locale),
  ].filter(Boolean).join(" · ");
}

/** "Diese Woche" and the two beside it, or the number. */
export function weekName(monday: string, today: string, { t }: Pick<I18n, "t">): string {
  const current = mondayOf(today);
  const near = { [addDays(current, -7)]: t.week.last, [current]: t.week.current, [addDays(current, 7)]: t.week.next };
  return near[monday] ?? fill(t.week.number, { number: weekNumberOf(monday) });
}

/** With the date for a day outside the week in view, where the name of the day alone would mislead. */
export function whenText({ date, slot }: When, i18n: I18n, monday = mondayOf(date)): string {
  const { t, locale } = i18n;
  const isInView = mondayOf(date) === monday;
  const day = isInView ? dayName(date, i18n) : formatDate(dateOf(date), locale, { weekday: "long", day: "numeric", month: "long" });
  // After a comma, only German keeps the capital letter.
  return `${day}, ${locale === "de-CH" ? t.slots[slot] : t.slots[slot].toLowerCase()}`;
}

export const occasionsText = (occasions: When[], i18n: I18n, monday?: string) =>
  formatList(occasions.map((occasion) => whenText(occasion, i18n, monday)), i18n.locale);

/** Only a dish is cooked. Everything else is just eaten. */
export function statusText(status: MealStatus, { type }: Pick<Meal, "type">, { t }: Pick<I18n, "t">): string {
  if (status === "planned") return t.plan.planned;
  return status === "cooked" && type !== "recipe" ? t.week.eaten : t.week[status];
}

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
