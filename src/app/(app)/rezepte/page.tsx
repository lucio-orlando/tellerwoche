import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import type { I18n } from "@/i18n/client";
import { fill, formatNumber, plural } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { searchText } from "@/server/input";
import { listRecipes, type RecipeSummary } from "@/server/recipes";
import { buttonClass } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { List } from "@/ui/list";
import { PageHeader } from "@/ui/page-header";
import { Doubts } from "./nutrition";
import { RecipePicture } from "./recipe-picture";
import { SearchField } from "./search-field";

export const generateMetadata = async () => ({ title: (await getI18n()).t.recipes.title });

const query = z.object({ suche: searchText.trim().catch("") });

export default async function RecipesPage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  const i18n = await getI18n();
  const { t } = i18n;
  const { suche: search } = query.parse(await searchParams);
  const recipes = await listRecipes(ctx, search);
  const add = (
    <Link href="/rezepte/neu" className={buttonClass()}>
      <Plus className="size-5" aria-hidden="true" />
      {t.recipes.add}
    </Link>
  );
  if (recipes.length === 0 && !search) {
    return (
      <>
        <PageHeader title={t.recipes.title} />
        <Card>
          <EmptyState title={t.recipes.emptyTitle} text={t.recipes.emptyText}>
            {add}
          </EmptyState>
        </Card>
      </>
    );
  }
  return (
    <>
      <PageHeader title={t.recipes.title} action={add} />
      <div className="grid gap-6">
        <SearchField search={search} />
        {recipes.length > 0 ? (
          <List>
            {recipes.map((recipe) => (
              <RecipeRow key={recipe.id} recipe={recipe} i18n={i18n} />
            ))}
          </List>
        ) : (
          <Card>
            <EmptyState title={t.recipes.nothingTitle} text={fill(t.recipes.nothingText, { search })} />
          </Card>
        )}
      </div>
    </>
  );
}

function RecipeRow({ recipe, i18n }: { recipe: RecipeSummary; i18n: I18n }) {
  const { id, title, imageId, servings, perServing, uncertain, hasIngredients } = recipe;
  const { t, locale } = i18n;
  const whole = (value: number) => formatNumber(value, locale, { maximumFractionDigits: 0 });
  return (
    <li>
      <Link href={`/rezepte/${id}`} className="flex items-center gap-4 p-3 -outline-offset-4 hover:bg-enamel-soft wide:p-4">
        <RecipePicture imageId={imageId} className="size-18 shrink-0 rounded-control" isSmall />
        <span className="grid min-w-0 grow gap-0.5">
          <span className="font-semibold">{title}</span>
          {hasIngredients && perServing ? (
            <>
              <span className="text-sm text-muted">
                {fill(t.goals.amounts.kcal, { amount: whole(perServing.macros.kcal) })}
                {" · "}
                {fill(t.goals.amounts.protein, { amount: whole(perServing.macros.protein) })}
                {" · "}
                <span className="whitespace-nowrap">{plural(t.recipes.servings, servings ?? 0, locale)}</span>
              </span>
              <Doubts missing={perServing.missing} uncertain={uncertain} i18n={i18n} />
            </>
          ) : (
            <span className="text-sm text-muted">{hasIngredients ? t.recipes.noServings : t.recipes.noIngredients}</span>
          )}
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />
      </Link>
    </li>
  );
}
