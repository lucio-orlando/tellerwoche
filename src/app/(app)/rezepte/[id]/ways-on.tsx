import { CalendarPlus, CookingPot, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { I18n } from "@/i18n/client";
import type { RecipeView } from "@/server/recipes";
import { buttonClass } from "@/ui/button";
import { canBePlanned, planHref } from "./plan-link";

type WaysOnProps = {
  recipe: RecipeView;
  /** The meal of today that it is planned for. Then cooking comes first, with what that meal needs. */
  mealToday?: string;
  isOnDay?: boolean;
  i18n: I18n;
};

type Way = { href: string; text: string; Icon: LucideIcon };

/** Cooking and planning, as far as the recipe has what they need. What is next comes first, and is the main button. */
export function WaysOn({ recipe, mealToday, isOnDay, i18n: { t } }: WaysOnProps) {
  const { id, ingredients, steps } = recipe;
  const cookHref = mealToday ? `/plan/${mealToday}/kochen` : `/rezepte/${id}/kochen`;
  const cook: Way[] = ingredients.length + steps.length > 0 ? [{ href: cookHref, text: t.cooking.title, Icon: CookingPot }] : [];
  const plan: Way[] = canBePlanned(recipe) ? [{ href: planHref(id), text: t.recipe.plan, Icon: CalendarPlus }] : [];
  const [main, beside] = isOnDay ? (["day", "dayQuiet"] as const) : (["primary", "secondary"] as const);
  return (
    <div className="flex flex-wrap gap-2 empty:hidden">
      {(mealToday ? [...cook, ...plan] : [...plan, ...cook]).map(({ href, text, Icon }, index) => (
        <Link key={href} href={href} className={buttonClass(index === 0 ? main : beside)}>
          <Icon className="size-5" aria-hidden="true" />
          {text}
        </Link>
      ))}
    </div>
  );
}
