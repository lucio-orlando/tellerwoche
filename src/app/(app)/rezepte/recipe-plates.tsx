import Link from "next/link";
import type { I18n } from "@/i18n/client";
import { fill, formatNumber } from "@/i18n/format";
import type { RecipeSummary } from "@/server/recipes";
import { DishPlate } from "@/ui/dish-plate";
import { Doubts } from "./nutrition";
import { type Plan, PlannedTag } from "./planned-tag";

/** Two plates beside each other on a phone, up to five on a wide screen, and one where the letters are large. */
export function RecipePlates({ recipes, plan, i18n }: { recipes: RecipeSummary[]; plan: Plan; i18n: I18n }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(8rem,100%),1fr))] gap-x-3.5 gap-y-4.5 wide:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] wide:gap-x-5 wide:gap-y-7">
      {recipes.map((recipe) => (
        <RecipePlate key={recipe.id} recipe={recipe} plan={plan} i18n={i18n} />
      ))}
    </ul>
  );
}

function RecipePlate({ recipe, plan: { today, days }, i18n }: { recipe: RecipeSummary; plan: Plan; i18n: I18n }) {
  const { id, title, titleLang, imageId } = recipe;
  const day = days.get(id);
  return (
    <li>
      <Link href={`/rezepte/${id}`} className="group grid justify-items-center gap-0.5 rounded-field text-center">
        <span lang={titleLang} className="font-semibold text-balance hyphens-auto group-hover:underline wide:text-row">{title}</span>
        <Values recipe={recipe} i18n={i18n} />
        {/* First to the eye. Whoever listens hears the name first. */}
        <span className="relative order-first mb-1.5 w-full max-w-33 wide:mb-2 wide:max-w-54">
          <DishPlate imageId={imageId} title={title} className="aspect-square w-full" isSmall />
          {day && (
            <span className="absolute top-0.5 right-0 grid rounded-tag ring-3 ring-ground *:px-2 *:py-1 wide:top-3 wide:right-2.5 wide:*:text-base">
              <PlannedTag day={day} today={today} i18n={i18n} />
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

/** Of a serving. What keeps them from being right, or from being there, stands in their place or right below. */
function Values({ recipe: { perServing, uncertain, hasIngredients }, i18n }: { recipe: RecipeSummary; i18n: I18n }) {
  const { t, locale } = i18n;
  const whole = (value: number) => formatNumber(value, locale, { maximumFractionDigits: 0 });
  if (!hasIngredients || !perServing) {
    return <span className="text-sm text-muted">{hasIngredients ? t.recipes.noServings : t.recipes.noIngredients}</span>;
  }
  const { macros: { kcal, protein }, missing } = perServing;
  return (
    <>
      <span className="text-sm text-muted">
        {fill(t.goals.amounts.kcal, { amount: whole(kcal) })}, {fill(t.goals.amounts.protein, { amount: whole(protein) })}
      </span>
      {/* One is enough here. The page of the recipe has them all. */}
      <Doubts missing={missing} uncertain={missing > 0 ? 0 : uncertain} isCentered i18n={i18n} />
    </>
  );
}
