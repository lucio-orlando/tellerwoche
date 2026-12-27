import { Check, ChevronRight, CircleDashed } from "lucide-react";
import Link from "next/link";
import { type Category, isKnown, isStrength, limitOf } from "@/domain/strengths";
import type { I18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { Place } from "@/server/ranking";
import type { RecipeView } from "@/server/recipes";
import { Section } from "@/ui/section";
import { addressOf } from "../address";
import { Nutrition } from "../nutrition";
import { amountText, gapText } from "../ranking-texts";

type Places = Record<Category, Place | null>;
type InsideProps = { recipe: RecipeView; places: Places; i18n: I18n };

const SHOWN = ["protein", "fibre", "saturatedFat", "produce"] as const;

/** What a serving brings: its values, and what it has much of. */
export function Inside({ recipe, places, i18n }: InsideProps) {
  const { t } = i18n;
  const { ingredients, perServing, measures } = recipe;
  const hasValues = ingredients.length > 0;
  // If an ingredient is unknown, nothing can be said about any of them, and the values above say so already.
  const hasFacts = perServing !== null && SHOWN.some((category) => isKnown(measures[category]));
  return (
    <Section title={t.ranking.inside} text={hasValues ? (perServing ? t.nutrition.perServing : t.nutrition.wholeRecipe) : undefined}>
      <Nutrition recipe={recipe} i18n={i18n} />
      {!perServing && <p className="text-muted">{t.nutrition.needsServings}</p>}
      {hasFacts && (
        <ul className="grid gap-x-12 week:grid-cols-2">
          {SHOWN.map((category) => (
            <Fact key={category} category={category} recipe={recipe} place={places[category]} i18n={i18n} />
          ))}
        </ul>
      )}
    </Section>
  );
}

type FactProps = { category: (typeof SHOWN)[number]; recipe: RecipeView; place: Place | null; i18n: I18n };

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
