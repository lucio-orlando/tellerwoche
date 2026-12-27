import { CircleDashed } from "lucide-react";
import type { I18n } from "@/i18n/client";
import { fill, formatNumber, plural } from "@/i18n/format";
import type { RecipeView } from "@/server/recipes";

type NutritionProps = { recipe: Pick<RecipeView, "ingredients" | "total" | "perServing" | "uncertain">; i18n: I18n };

/** Per serving if possible. Energy first, then the rest. What is missing or only a guess stands right below, never hidden. */
export function Nutrition({ recipe: { ingredients, total, perServing, uncertain }, i18n }: NutritionProps) {
  const { t, locale } = i18n;
  const { macros, missing } = perServing ?? total;
  const whole = (value: number) => formatNumber(value, locale, { maximumFractionDigits: 0 });
  // 0 kcal would be a value, and wrong.
  if (ingredients.length === 0) return <p className="text-muted">{t.nutrition.needsIngredients}</p>;
  return (
    <div className="grid gap-4">
      <dl className="flex flex-wrap gap-x-4 gap-y-3">
        <div className="flex basis-full flex-row-reverse flex-wrap-reverse items-baseline justify-end gap-2">
          <dt className="text-muted">{t.nutrition.kcal}</dt>
          <dd className="text-xl font-semibold whitespace-nowrap tabular-nums">{whole(macros.kcal)}</dd>
        </div>
        {(["protein", "fat", "carbs"] as const).map((name) => (
          <div key={name} className="flex grow basis-0 flex-col-reverse justify-end wrap-normal">
            <dt className="text-sm text-muted">{t.nutrition[name]}</dt>
            <dd className="font-semibold whitespace-nowrap tabular-nums">{fill(t.nutrition.grams, { amount: whole(macros[name]) })}</dd>
          </div>
        ))}
      </dl>
      <Doubts missing={missing} uncertain={uncertain} i18n={i18n} />
    </div>
  );
}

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
