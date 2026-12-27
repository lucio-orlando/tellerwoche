import { CircleDashed } from "lucide-react";
import type { I18n } from "@/i18n/client";
import { fill, formatNumber, plural } from "@/i18n/format";
import type { RecipeView } from "@/server/recipes";

type NutritionProps = { recipe: Pick<RecipeView, "ingredients" | "total" | "perServing" | "uncertain">; i18n: I18n };

/** Per serving if possible, in one line with the energy first. What is missing or only a guess stands right below, never hidden. */
export function Nutrition({ recipe: { ingredients, total, perServing, uncertain }, i18n }: NutritionProps) {
  const { t, locale } = i18n;
  const { macros, missing } = perServing ?? total;
  const whole = (value: number) => formatNumber(value, locale, { maximumFractionDigits: 0 });
  // 0 kcal would be a value, and wrong.
  if (ingredients.length === 0) return <p className="text-muted">{t.nutrition.needsIngredients}</p>;
  return (
    <div className="grid gap-4">
      <dl className="flex max-w-100 flex-wrap justify-between gap-x-3 gap-y-3">
        <Value name={t.nutrition.kcal} value={whole(macros.kcal)} />
        {(["protein", "fat", "carbs"] as const).map((name) => (
          <Value key={name} name={t.nutrition[name]} value={fill(t.nutrition.grams, { amount: whole(macros[name]) })} />
        ))}
      </dl>
      <Doubts missing={missing} uncertain={uncertain} i18n={i18n} />
    </div>
  );
}

const Value = ({ name, value }: { name: string; value: string }) => (
  <div className="flex flex-col-reverse justify-end wrap-normal">
    <dt className="text-sm text-muted">{name}</dt>
    <dd className="text-row font-bold whitespace-nowrap tabular-nums">{value}</dd>
  </div>
);

type DoubtsProps = {
  missing: number;
  uncertain: number;
  /** Below a plate, where the sign belongs to the first word and not to the edge. */
  isCentered?: boolean;
  i18n: I18n;
};

/** Why the values may be wrong. Nothing if they are not. */
export function Doubts({ missing, uncertain, isCentered, i18n: { t, locale } }: DoubtsProps) {
  if (missing === 0 && uncertain === 0) return null;
  const doubts = [
    missing > 0 && plural(t.nutrition.missing, missing, locale),
    uncertain > 0 && plural(t.nutrition.uncertain, uncertain, locale),
  ].filter((doubt) => doubt !== false);
  return (
    <span className="grid gap-1 text-sm text-muted">
      {doubts.map((doubt) => (
        <span key={doubt} className={isCentered ? "text-center text-balance" : "flex gap-1.5"}>
          <CircleDashed className={`size-4 shrink-0 ${isCentered ? "mr-1.5 inline align-[-0.125em]" : "mt-0.5"}`} aria-hidden="true" />
          {doubt}
        </span>
      ))}
    </span>
  );
}
