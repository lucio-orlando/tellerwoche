import { CircleDashed, ListChecks } from "lucide-react";
import Link from "next/link";
import { splitAmount } from "@/domain/split-amount";
import type { I18n } from "@/i18n/client";
import { colon, plural } from "@/i18n/format";
import type { RecipeView } from "@/server/recipes";
import { buttonClass } from "@/ui/button";
import { addedAmount } from "../added-amount";
import { type LineProps, Remarks } from "../line-summary";
import { isOpen, lineText } from "../line-text";

const HEADING = "recipe-ingredients";

/** The wording of the recipe or its translation, for its own servings. How a line counts stands below it only as long as nobody has confirmed it. */
export function Ingredients({ recipe: { id, servings, ingredients }, i18n }: { recipe: RecipeView; i18n: I18n }) {
  const { t, locale } = i18n;
  const open = ingredients.filter(isOpen).length;
  const hasAmounts = ingredients.some(({ shownLine }) => splitAmount(shownLine.text).amount !== null);
  return (
    <section aria-labelledby={HEADING} className="@container grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id={HEADING} className="text-lg">{t.recipe.ingredients}</h2>
        {servings !== null && <p className="text-muted">{plural(t.recipes.servings, servings, locale)}</p>}
      </div>
      {ingredients.length > 0 ? (
        // The amounts share a column, which is as wide as the widest of them. With large text on a small phone, they stand above the food.
        <ul
          className={`grid grid-cols-[minmax(0,1fr)] gap-x-3.5 gap-y-3.5 ${hasAmounts ? "@min-[13rem]:grid-cols-[fit-content(40%)_minmax(0,1fr)]" : ""}`}
        >
          {ingredients.map((line) => (
            <Ingredient key={line.id} line={line} i18n={i18n} />
          ))}
        </ul>
      ) : (
        <p className="text-muted">{t.recipe.noIngredients}</p>
      )}
      <div>
        <Link href={`/rezepte/${id}/pruefen`} className={buttonClass("secondary")}>
          <ListChecks className="size-5 shrink-0" aria-hidden="true" />
          {open > 0 ? plural(t.recipe.review, open, locale) : t.recipe.editIngredients}
        </Link>
      </div>
    </section>
  );
}

function Ingredient({ line, i18n }: LineProps) {
  const { text, lang } = line.shownLine;
  const { amount, food } = splitAmount(text);
  // That a settled line counts goes without saying, so only its weight stands beside it.
  const added = isOpen(line) ? null : addedAmount(line, i18n);
  return (
    <li className="col-span-full grid grid-cols-subgrid">
      {amount && (
        <>
          <span lang={lang} className="font-bold wrap-break-word tabular-nums @min-[13rem]:text-right">{amount}</span>{" "}
        </>
      )}
      <span className="-col-end-1 flex min-w-0 flex-wrap justify-between gap-x-4">
        <span className="min-w-0 grow basis-32 @max-[15rem]:hyphens-auto">
          <span lang={lang} className="block">{food}</span>
          <Aside line={line} i18n={i18n} />
        </span>
        {added && <span className="text-muted tabular-nums">{added}</span>}
      </span>
    </li>
  );
}

function Aside({ line, i18n }: LineProps) {
  const { t } = i18n;
  return (
    <>
      {isOpen(line) ? (
        <span className="flex gap-1.5 text-sm text-muted">
          <CircleDashed className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            {line.uncertain && `${t.review.suggestion}${colon(i18n.locale)}`}
            {lineText(line, i18n)}
          </span>
        </span>
      ) : (
        line.status !== "ok" && (
          <span className="block text-sm text-muted">{line.status === "ignored" ? t.review.ignored : t.review.noAmountText}</span>
        )
      )}
      <Remarks line={line} i18n={i18n} />
    </>
  );
}
