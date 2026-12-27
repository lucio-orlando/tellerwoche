import { Check, ChevronRight, CircleDashed } from "lucide-react";
import Link from "next/link";
import { type Category, isKnown, isStrength, limitOf } from "@/domain/strengths";
import { fill } from "@/i18n/format";
import type { ServerI18n } from "@/server/i18n";
import type { Place } from "@/server/ranking";
import type { RecipeView } from "@/server/recipes";
import { ListHeading } from "@/ui/list-heading";
import { addressOf } from "../address";
import { Nutrition } from "../nutrition";
import { amountText, gapText } from "../ranking-texts";

const SHOWN = ["protein", "fibre", "saturatedFat", "produce"] as const;

// On a phone, the values stand right below the dish and the strengths after the steps. From `week` on, there is room for both
// below the ingredients and the steps, under one title. So each of them has it, but only one shows it.
type ValuesProps = { recipe: RecipeView; i18n: ServerI18n };

/** What a serving brings. */
export function Values({ recipe, i18n }: ValuesProps) {
  const { t } = i18n;
  const amount = recipe.perServing ? t.nutrition.perServing : t.nutrition.wholeRecipe;
  return (
    <section className="col-span-full week:order-1">
      <div className="week:hidden">
        <ListHeading>{amount}</ListHeading>
      </div>
      <div className="mb-5 max-week:hidden">
        <h2 className="text-lg">{t.ranking.inside}</h2>
        {recipe.ingredients.length > 0 && <p className="mt-1 text-muted">{amount}</p>}
      </div>
      <Nutrition recipe={recipe} i18n={i18n} />
      {!recipe.perServing && <p className="mt-3 text-muted">{t.nutrition.needsServings}</p>}
    </section>
  );
}

type StrengthsProps = { recipe: RecipeView; places: Record<Category, Place | null>; i18n: ServerI18n };

/** What a serving has much of, and the place of the recipe among all others. */
export function Strengths({ recipe, places, i18n }: StrengthsProps) {
  const { t } = i18n;
  // If an ingredient is unknown, nothing can be said about any of them, and that already stands with the values.
  if (!recipe.perServing || !SHOWN.some((category) => isKnown(recipe.measures[category]))) return null;
  return (
    <section aria-label={t.ranking.inside} className="col-span-full week:order-1 week:-mt-4">
      <h2 className="mb-3 text-lg week:hidden">{t.ranking.inside}</h2>
      <ul className="grid gap-x-12 week:grid-cols-2">
        {SHOWN.map((category) => (
          <Fact key={category} category={category} recipe={recipe} place={places[category]} i18n={i18n} />
        ))}
      </ul>
    </section>
  );
}

type FactProps = { category: (typeof SHOWN)[number]; recipe: RecipeView; place: Place | null; i18n: ServerI18n };

/** Only what is a strength gets a mark and is called so. Everything else is just a value. It stands below with large letters on a small phone. */
function Fact({ category, recipe: { measures }, place, i18n }: FactProps) {
  const { t } = i18n;
  const measure = measures[category];
  const isStrong = isStrength(category, measure);
  const content = (
    <>
      {isStrong ? (
        <span className="grid size-7.5 shrink-0 place-items-center rounded-full bg-ink text-ground forced-colors:border">
          <Check className="size-4.5" strokeWidth={3} aria-hidden="true" />
        </span>
      ) : isKnown(measure) ? (
        <span className="size-7.5 shrink-0 rounded-full bg-quiet forced-colors:border" />
      ) : (
        <CircleDashed className="size-7.5 shrink-0 text-muted" strokeWidth={1.5} aria-hidden="true" />
      )}
      <span className="flex min-w-0 grow items-center gap-3 @max-[16rem]:block">
        <span className="block min-w-0 grow">
          <span className="block font-bold hyphens-auto">{isStrong ? t.ranking.strengths[category] : t.ranking.names[category]}</span>
          <span className="block text-sm text-muted">
            {isKnown(measure) ? fill(t.ranking.basis[category], { limit: amountText(category, limitOf(category)!, i18n) }) : gapText(measure, i18n)}
          </span>
        </span>
        {isKnown(measure) && (
          <span className="block shrink-0 text-right tabular-nums @max-[16rem]:text-left">
            <span className="block font-bold">{amountText(category, measure.value, i18n)}</span>
            {place && <span className="block text-sm text-muted">{fill(t.ranking.placeOf, place)}</span>}
          </span>
        )}
      </span>
    </>
  );
  const row = "flex items-center gap-3 py-2.5";
  return (
    <li className="@container">
      {place ? (
        <Link href={addressOf({ search: "", isAtHome: false, category })} className={`${row} -mx-3 rounded-field px-3 hover:bg-quiet`}>
          {content}
          <ChevronRight className="-ml-1 size-5 shrink-0 text-muted" aria-hidden="true" />
        </Link>
      ) : (
        <div className={row}>{content}</div>
      )}
    </li>
  );
}
