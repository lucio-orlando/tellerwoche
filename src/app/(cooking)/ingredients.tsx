"use client";

import { type Amount, amountFor } from "@/domain/cooking";
import { splitAmount } from "@/domain/split-amount";
import type { Unit } from "@/domain/units";
import { amountText, isSingular, writeAmount } from "@/i18n/amount";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, formatNumber, plural } from "@/i18n/format";
import { checkboxClass } from "@/ui/checkbox";
import { gramsText } from "../(app)/rezepte/line-text";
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
  if (servings === null || dish.servings === null) return <p>{t.cooking.noServings}</p>;
  return (
    <p>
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
        <li key={line.id} className="break-inside-avoid border-b border-line">
          <label className="group flex min-h-14 cursor-pointer items-start gap-[min(0.875rem,3.5vw)] py-3">
            <input
              type="checkbox"
              checked={pot.ticked.has(line.id)}
              onChange={() => pot.onTick(line.id)}
              className={`mt-0.5 ${checkboxClass}`}
            />
            <LineText line={line} factor={factor} />
          </label>
        </li>
      ))}
    </ul>
  );
}

/**
 * The amount for these servings beside the food, or the wording of the recipe if there is no better one. The amounts
 * stand below each other. Where little room is left beside a long one, such as with large text, the food goes below it.
 */
function LineText({ line, factor }: { line: DishLine; factor: number }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const { amount, times } = amountFor(line, factor);
  const written = amount ? partsOf(line, amount, i18n) : times === null ? splitAmount(line.text) : { amount: null, food: line.text };
  return (
    <span className="flex min-w-0 grow flex-wrap gap-x-3 group-has-checked:text-muted group-has-checked:line-through @max-[15rem]:hyphens-auto">
      <strong lang={amount ? undefined : "de"} className="min-w-[4.125rem] text-row leading-7 font-bold tabular-nums">{written.amount}</strong>{" "}
      <span className="min-w-0 grow basis-28">
        <span lang="de" className="block text-row leading-7">{written.food}</span>
        {times !== null && (
          <span className="block font-semibold">{fill(t.cooking.times, { times: formatNumber(times, locale, { maximumFractionDigits: 2 }) })}</span>
        )}
        {amount && (line.saysMore || !line.isAsWritten) && <span className="block text-sm text-muted">{fill(t.cooking.inRecipe, { line: line.text })}</span>}
      </span>
    </span>
  );
}

function partsOf(line: DishLine, { quantity, unit, grams }: Amount, i18n: I18n): { amount: string; food: string } {
  // The number and its unit stay on one line.
  const weight = COUNTED.has(unit) && grams !== null && grams >= 1 ? ` (${gramsText(grams, i18n).replace(" ", "\u00a0")})` : "";
  const isPiece = unit === null || unit === "stueck";
  // "1½ Eier", as long as the name fits to the number.
  const pieces = isPiece ? line.pieces[isSingular(quantity) ? "one" : "many"] : null;
  if (pieces) return { amount: writeAmount(quantity, i18n.locale), food: `${pieces}${weight}` };
  return { amount: `${amountText(quantity, unit, i18n)}${weight}`, food: line.food ?? "" };
}

/** Of what is counted, the weight says more than half a can. */
const COUNTED = new Set<Unit | null>([null, "stueck", "zehe", "bund", "dose", "packung"]);
