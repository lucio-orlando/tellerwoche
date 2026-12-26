"use client";

import { amountFor } from "@/domain/cooking";
import { amountText } from "@/i18n/amount";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, formatNumber, plural } from "@/i18n/format";
import type { Amount } from "@/domain/cooking";
import type { Unit } from "@/domain/units";
import { checkboxClass } from "@/ui/checkbox";
import type { Dish, DishLine } from "./load-dish";

/** How much is cooked, and which ingredients are ready. Nothing of it is stored. */
export type Pot = {
  /** Null if nobody knows how many servings the recipe is for. */
  servings: number | null;
  ticked: ReadonlySet<string>;
  onTick: (lineId: string) => void;
};

/** For how many servings the amounts are, and if they differ, for how many the recipe is. */
export function ServingsText({ dish, servings }: { dish: Dish; servings: number | null }) {
  const { t, locale } = useI18n();
  if (servings === null || dish.servings === null) return <p className="text-muted">{t.cooking.noServings}</p>;
  return (
    <p className="text-muted">
      {plural(t.cooking.forServings, servings, locale)}
      {servings !== dish.servings && <span className="block text-sm">{plural(t.plan.recipeFor, dish.servings, locale)}</span>}
    </p>
  );
}

/** Everything that goes into the dish, to tick off. `isWide` puts it into columns where there is room. */
export function IngredientList({ dish, pot, isWide }: { dish: Dish; pot: Pot; isWide?: boolean }) {
  const { t } = useI18n();
  if (dish.lines.length === 0) return <p className="text-muted">{t.recipe.noIngredients}</p>;
  const factor = pot.servings && dish.servings ? pot.servings / dish.servings : 1;
  return (
    <ul className={isWide ? "gap-x-10 @min-[44rem]:columns-2" : undefined}>
      {dish.lines.map((line) => (
        <li key={line.id} className="break-inside-avoid border-b-2 border-ground">
          <label className="group flex min-h-14 cursor-pointer items-start gap-3.5 py-3">
            <input
              type="checkbox"
              checked={pot.ticked.has(line.id)}
              onChange={() => pot.onTick(line.id)}
              className={`mt-0.5 ${checkboxClass}`}
            />
            <span className="min-w-0 group-has-checked:text-muted group-has-checked:line-through">
              <LineText line={line} factor={factor} />
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}

/** The wording of the recipe, and above it the amount for these servings if that is another one. */
function LineText({ line, factor }: { line: DishLine; factor: number }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const { amount, times } = amountFor(line, factor);
  if (!amount) {
    return (
      <>
        <span lang="de" className="block text-lg leading-7">{line.text}</span>
        {times !== null && (
          <span className="block font-semibold">{fill(t.cooking.times, { times: formatNumber(times, locale, { maximumFractionDigits: 2 }) })}</span>
        )}
      </>
    );
  }
  return (
    <>
      <span lang="de" className="block text-lg leading-7">
        <strong className="font-bold">{cookingAmount(amount, i18n)}</strong> {line.food}
      </span>
      <span className="block text-sm text-muted">{fill(t.cooking.inRecipe, { line: line.text })}</span>
    </>
  );
}

/** Of what is counted, the weight says more than half a can. */
const COUNTED = new Set<Unit | null>([null, "stueck", "zehe", "bund", "dose", "packung"]);

function cookingAmount({ quantity, unit, grams }: Amount, i18n: I18n): string {
  const text = amountText(quantity, unit, i18n);
  return COUNTED.has(unit) && grams !== null && grams >= 1 ? `${text} (${amountText({ min: Math.round(grams), max: Math.round(grams) }, "g", i18n)})` : text;
}
