import { addDays, dateOf, mondayOf, weekNumberOf } from "@/domain/dates";
import { roundPortion } from "@/domain/dividing";
import type { MealStatus } from "@/domain/meal";
import type { I18n } from "@/i18n/client";
import { fill, formatDate, formatList, formatNumber, plural, pluralForm } from "@/i18n/format";
import type { When } from "./draft";
import { dayName, type Meal, type Person, type PersonTotal } from "./week-data";

// How the week puts numbers and people into words, wherever they appear.

/** With {amount}, such as "0.75 Portionen". */
export function portions(forms: { one: string; other: string }, servings: number, i18n: I18n): string {
  const amount = servingsText(servings, i18n);
  return fill(pluralForm(forms, roundPortion(servings), i18n.locale), { amount, count: amount });
}

/** Such as "0.75". Fractions are for recipes, as here numbers are compared. */
export const servingsText = (servings: number, { locale }: I18n) => formatNumber(roundPortion(servings), locale, { maximumFractionDigits: 2 });

export const whole = (value: number, { locale }: Pick<I18n, "locale">) => formatNumber(value, locale, { maximumFractionDigits: 0 });

/** Rounds to 0. */
const isNothing = (value: number) => value < 0.5;

/**
 * "mind." in front as soon as something is missing, so that no number looks complete that is not. Null where
 * nothing is known at all, as "at least 0" says nothing.
 */
export function known(value: number, isComplete: boolean, i18n: I18n): string | null {
  if (isComplete) return whole(value, i18n);
  return isNothing(value) ? null : fill(i18n.t.week.atLeast, { amount: whole(value, i18n) });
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

type Goals = Person["goals"];
type Nutrient = "protein" | "fat" | "carbs";

const isComplete = ({ total, uncounted }: PersonTotal) => total.missing === 0 && uncounted === 0;
/** Of some days nothing is known at all. */
const isUnknown = (day: PersonTotal) => !isComplete(day) && isNothing(day.total.macros.kcal);
const besideGoal = (value: number, goal: number | null | undefined, i18n: I18n) =>
  goal ? fill(i18n.t.week.ofGoal, { amount: whole(value, i18n), goal: whole(goal, i18n) }) : whole(value, i18n);
const orMore = (amount: string, day: PersonTotal, { t }: I18n) => (isComplete(day) ? amount : fill(t.week.atLeast, { amount }));

/** Such as "mind. 1’135 von 2’000", without the unit. Null if nothing is known. */
export function energyText(day: PersonTotal, goals: Goals, i18n: I18n): string | null {
  return isUnknown(day) ? null : orMore(besideGoal(day.total.macros.kcal, goals?.kcal, i18n), day, i18n);
}

/** Such as "38 von 100", without the unit. Null if nothing is known, also where the energy is. */
export function nutrientText(day: PersonTotal, name: Nutrient, goals: Goals, i18n: I18n): string | null {
  const value = day.total.macros[name];
  return !isComplete(day) && isNothing(value) ? null : orMore(besideGoal(value, goals?.[name], i18n), day, i18n);
}

/** Fat and carbohydrates, for those who have a goal for them, with their units. */
export const otherNutrientsText = (day: PersonTotal, goals: Goals, i18n: I18n): string =>
  (["fat", "carbs"] as const)
    .flatMap((name) => {
      const amount = goals?.[name] ? nutrientText(day, name, goals, i18n) : null;
      return amount === null ? [] : fill(i18n.t.goals.amounts[name], { amount });
    })
    .join(" · ");

/** The most that is doubtful about anybody, said once for all. Whoever has no number has the reason beside the name. */
export function doubtsOfDay(days: PersonTotal[], i18n: I18n): string {
  const counted = days.filter((day) => !isUnknown(day));
  const most = (count: (day: PersonTotal) => number) => Math.max(0, ...counted.map(count));
  const [missing, uncertain, uncounted] = [most(({ total }) => total.missing), most((day) => day.uncertain), most((day) => day.uncounted)];
  return doubtsText({ missing, uncertain, uncounted }, i18n);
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
export const eatersText = (meal: Meal, people: Person[], i18n: I18n): string => joined(eatersOf(meal, people, i18n), i18n);

/** With the time of the day, such as "Abendessen für alle" or "Abendessen ohne Mia". */
export function mealForText(meal: Meal, people: Person[], i18n: I18n): string {
  const slot = i18n.t.slots[meal.slot];
  const who = eatersOf(meal, people, i18n);
  if (who.names.length === 0) return slot;
  const eaters = joined(who, i18n);
  return who.isList ? fill(i18n.t.week.mealFor, { slot, eaters }) : `${slot} ${eaters}`;
}

type Eaters = { names: string[]; isList: boolean };

/** "Ohne Mia und 2 Gäste" would be without the guests too. */
const joined = ({ names, isList }: Eaters, { locale }: I18n) => (isList ? formatList(names, locale) : names.join(" · "));

/** `isList` if the names are those of who eats, and not something else about them. */
function eatersOf(meal: Meal, people: Person[], i18n: I18n): Eaters {
  const { t, locale } = i18n;
  const members = people.filter(({ isRemoved }) => !isRemoved);
  const eats = new Set(meal.eaters.map(({ personId }) => personId));
  const eaters = people.filter(({ id }) => eats.has(id));
  const absent = members.filter(({ id }) => !eats.has(id));
  const guests = meal.type === "recipe" && meal.guests > 0 ? [plural(t.week.guests, meal.guests, locale)] : [];
  if (eaters.length === 0) return guests.length > 0 ? { names: guests, isList: true } : { names: [t.week.aheadOnly], isList: false };
  const isEverybody = absent.length === 0 && eaters.length === members.length;
  if (isEverybody) return { names: [...(members.length > 1 ? [t.week.everyone] : []), ...guests], isList: true };
  if (absent.length === 1 && eaters.length === members.length - 1 && members.length > MAX_NAMES) {
    return { names: [fill(t.week.without, { name: absent[0]!.name }), ...guests], isList: false };
  }
  if (eaters.length <= MAX_NAMES) return { names: [...eaters.map((person) => nameOf(person, i18n)), ...guests], isList: true };
  return { names: [plural(t.week.people, eaters.length, locale), ...guests], isList: true };
}

/**
 * What a closed day says besides its main dish: the one other meal, or how many more there are. Without any, who eats
 * the main dish, and when, if it is no dinner.
 */
export function besideMainText(main: Meal, meals: Meal[], people: Person[], i18n: I18n): string {
  const { t, locale } = i18n;
  if (main.status === "skipped") return t.week.skipped;
  const [other, ...more] = meals.filter((meal) => meal !== main && meal.status !== "skipped");
  if (other && more.length > 0) return plural(t.week.moreMeals, more.length + 1, locale);
  // The dish itself was there before, so where a leftover is from says more.
  if (other) return fill(t.week.also, { at: t.week.at[other.slot], what: leftoverText(other, i18n) ?? other.title });
  const at = main.slot !== "abendessen" && t.week.at[main.slot];
  return [at, leftoverText(main, i18n), eatersText(main, people, i18n)].filter(Boolean).join(", ");
}

/** Which day a leftover is from. Nothing for all other meals. */
export const leftoverText = (meal: Meal, i18n: I18n): string | undefined =>
  meal.type === "leftover" ? fill(i18n.t.week.leftoverOf, { day: dayName(meal.source.date, i18n) }) : undefined;
