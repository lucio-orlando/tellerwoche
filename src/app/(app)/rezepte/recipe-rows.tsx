import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { I18n } from "@/i18n/client";
import type { RecipeAtHome } from "@/server/suggestions";
import { DishPlate } from "@/ui/dish-plate";
import { List } from "@/ui/list";
import { atHomeText } from "./at-home-text";
import { type Plan, PlannedTag } from "./planned-tag";

/** With what is there and what is missing, which takes more words than there is room for below a plate. */
export function RecipeRows({ recipes, plan, i18n }: { recipes: RecipeAtHome[]; plan: Plan; i18n: I18n }) {
  return (
    <div className="max-w-3xl">
      <List>
        {recipes.map((recipe) => (
          <RecipeRow key={recipe.id} recipe={recipe} plan={plan} i18n={i18n} />
        ))}
      </List>
    </div>
  );
}

function RecipeRow({ recipe: { id, title, titleLang, imageId, atHome }, plan: { today, days }, i18n }: { recipe: RecipeAtHome; plan: Plan; i18n: I18n }) {
  const day = days.get(id);
  const { summary, gaps } = atHomeText(atHome, i18n);
  return (
    <li className="@container">
      <Link href={`/rezepte/${id}`} className="flex items-center gap-4 px-4 py-3 -outline-offset-4 hover:bg-quiet wide:px-5">
        <DishPlate imageId={imageId} title={title} className="size-16 @max-[16rem]:hidden" isSmall />
        <span className="grid min-w-0 grow gap-0.5">
          <span className="text-row">
            <span lang={titleLang} className="mr-2 font-semibold hyphens-auto">{title}</span>
            {day && <PlannedTag day={day} today={today} i18n={i18n} />}
          </span>
          {summary && <span className="text-sm font-semibold">{summary}</span>}
          {gaps && <span className="text-sm text-muted">{gaps}</span>}
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />
      </Link>
    </li>
  );
}
