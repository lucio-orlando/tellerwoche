"use client";

import { type Amount, amountFor } from "@/domain/cooking";
import { splitAmount } from "@/domain/split-amount";
import type { Unit } from "@/domain/units";
import { amountText, isSingular, writeAmount } from "@/i18n/amount";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, formatNumber, plural } from "@/i18n/format";
import { checkboxClass } from "@/ui/checkbox";
import { FilledText } from "@/ui/filled-text";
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

/** `size` is that of the letters, and `amount` the room for the longest usual one, so that the foods stand below each other. */
const LOOKS = {
  /** A list beside something else. */
  row: { list: "", size: "text-row leading-7", amount: "min-w-[4.125rem]" },
  /** The page of all ingredients, in columns where there is room. */
  page: {
    list: "gap-x-10 @min-[44rem]:columns-2 desk:gap-x-14",
    size: "text-row leading-7 desk:text-[clamp(1.25rem,1.6vw,1.875rem)] desk:leading-[1.4]",
    amount: "min-w-[4.125rem] desk:min-w-[3.6em]",
  },
  /** What is needed right now. */
  now: { list: "font-bold", size: "text-row leading-7 desk:text-[clamp(1.375rem,1.75vw,2.125rem)] desk:leading-[1.25]", amount: "min-w-[4.125rem] desk:min-w-0 desk:empty:hidden" },
};
type Look = keyof typeof LOOKS;

/** Everything that goes into the dish, to tick off, or only the given `lines` of it. */
export function IngredientList({ dish, pot, lines = dish.lines, look = "row" }: { dish: Dish; pot: Pot; lines?: DishLine[]; look?: Look }) {
  const { t } = useI18n();
  if (dish.lines.length === 0) return <p className="text-muted">{t.recipe.noIngredients}</p>;
  const factor = pot.servings && dish.servings ? pot.servings / dish.servings : 1;
  return (
    <ul className={LOOKS[look].list}>
      {lines.map((line) => (
        <li key={line.id} className="break-inside-avoid border-b border-line">
          <label className="group flex min-h-14 cursor-pointer items-start gap-[min(0.875rem,3.5vw)] py-3">
            <input
              type="checkbox"
              checked={pot.ticked.has(line.id)}
              onChange={() => pot.onTick(line.id)}
              className={`mt-0.5 ${checkboxClass}`}
            />
            <LineText line={line} factor={factor} look={look} />
          </label>
        </li>
      ))}
    </ul>
  );
}

/** The ingredients that a step names first, and all others below them, as the app may have missed one. */
export function StepIngredients({ dish, pot, step }: { dish: Dish; pot: Pot; step: Dish["steps"][number] }) {
  const { t } = useI18n();
  const needed = dish.lines.filter(({ id }) => step.needs.includes(id));
  const others = dish.lines.filter(({ id }) => !step.needs.includes(id));
  const groups = [
    { title: t.cooking.forStep, lines: needed, look: "now" as const },
    { title: needed.length > 0 ? t.cooking.otherIngredients : t.recipe.ingredients, lines: others, look: "row" as const },
  ].filter(({ lines }) => lines.length > 0);
  if (groups.length === 0) return <IngredientList dish={dish} pot={pot} />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-7">
      {groups.map(({ title, lines, look }, i) => (
        <div key={title} role="group" aria-label={title} className="@container">
          <p className={i === 0 ? "text-row leading-tight font-extrabold tracking-[-0.02em] desk:text-lg" : "font-semibold"}>{title}</p>
          {i === groups.length - 1 && (
            <div className="text-muted">
              <ServingsText dish={dish} servings={pot.servings} />
            </div>
          )}
          <IngredientList dish={dish} pot={pot} lines={lines} look={look} />
        </div>
      ))}
    </div>
  );
}

/**
 * The amount for these servings beside the food, or the wording of the recipe if there is no better one. The amounts
 * stand below each other. Where little room is left beside a long one, such as with large text, the food goes below it.
 */
function LineText({ line, factor, look }: { line: DishLine; factor: number; look: Look }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const { amount, times } = amountFor(line, factor);
  const { size, amount: room } = LOOKS[look];
  const written = amount ? partsOf(line, amount, i18n) : times === null ? splitAmount(line.text) : { amount: null, food: line.text };
  return (
    <span className="flex min-w-0 grow flex-wrap gap-x-3 group-has-checked:text-muted group-has-checked:line-through @max-[15rem]:hyphens-auto">
      <strong lang={amount ? undefined : line.lang} className={`font-bold tabular-nums ${size} ${room}`}>{written.amount}</strong>{" "}
      <span className="min-w-0 grow basis-28">
        <span lang={amount ? line.foodLang : line.lang} className={`block ${size}`}>{written.food}</span>
        {times !== null && (
          <span className="block text-base font-semibold">{fill(t.cooking.times, { times: formatNumber(times, locale, { maximumFractionDigits: 2 }) })}</span>
        )}
        {amount && (line.saysMore || !line.isAsWritten) && (
          <span className="block text-sm font-normal text-muted">
            <FilledText text={t.cooking.inRecipe} name="line"><span lang={line.lang}>{line.text}</span></FilledText>
          </span>
        )}
      </span>
    </span>
  );
}

function partsOf(line: DishLine, { quantity, unit, grams }: Amount, i18n: I18n): { amount: string; food: string } {
  // The number and its unit stay on one line.
  const weight = COUNTED.has(unit) && grams !== null && grams >= 1 ? ` (${gramsText(grams, i18n).replace(" ", "\u00a0")})` : "";
  const isPiece = unit === null || unit === "stueck";
  // "1½ Eier", as long as the name fits to the number.
  const pieces = isPiece ? line.pieces[isSingular(quantity, i18n.locale) ? "one" : "many"] : null;
  if (pieces) return { amount: writeAmount(quantity, i18n.locale), food: `${pieces}${weight}` };
  return { amount: `${amountText(quantity, unit, i18n)}${weight}`, food: line.food ?? "" };
}

/** Of what is counted, the weight says more than half a can. */
const COUNTED = new Set<Unit | null>([null, "stueck", "zehe", "bund", "dose", "packung"]);
