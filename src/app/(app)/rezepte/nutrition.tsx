import { CircleDashed, TriangleAlert } from "lucide-react";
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
      <dl className="grid grid-cols-3 gap-x-4 gap-y-3">
        <div className="col-span-3 flex flex-row-reverse items-baseline justify-end gap-2">
          <dt className="text-muted">{t.nutrition.kcal}</dt>
          <dd className="text-xl font-semibold tabular-nums">{whole(macros.kcal)}</dd>
        </div>
        {(["protein", "fat", "carbs"] as const).map((name) => (
          <div key={name} className="flex flex-col-reverse justify-end">
            <dt className="text-sm text-muted">{t.nutrition[name]}</dt>
            <dd className="font-semibold tabular-nums">{fill(t.nutrition.grams, { amount: whole(macros[name]) })}</dd>
          </div>
        ))}
      </dl>
      <Doubts missing={missing} uncertain={uncertain} i18n={i18n} />
    </div>
  );
}

/** Why the values may be wrong. Nothing if they are not. */
export function Doubts({ missing, uncertain, i18n: { t, locale } }: { missing: number; uncertain: number; i18n: I18n }) {
  if (missing === 0 && uncertain === 0) return null;
  return (
    <span className="grid gap-1 text-sm">
      {missing > 0 && (
        <span className="flex gap-1.5 font-medium text-danger">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {plural(t.nutrition.missing, missing, locale)}
        </span>
      )}
      {uncertain > 0 && (
        <span className="flex gap-1.5 text-muted">
          <CircleDashed className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {plural(t.nutrition.uncertain, uncertain, locale)}
        </span>
      )}
    </span>
  );
}
