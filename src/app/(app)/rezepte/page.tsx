import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import type { I18n } from "@/i18n/client";
import { fill, formatNumber } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { searchText } from "@/server/input";
import { listRecipes, type RecipeSummary } from "@/server/recipes";
import { type RecipeAtHome, recipesByStock } from "@/server/suggestions";
import { buttonClass } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { List } from "@/ui/list";
import { PageHeader } from "@/ui/page-header";
import { atHomeText, leftOutText } from "./at-home-text";
import { Doubts } from "./nutrition";
import { RecipePicture } from "./recipe-picture";
import { RecipeSearch } from "./recipe-search";

export const generateMetadata = async () => ({ title: (await getI18n()).t.recipes.title });

const query = z.object({ suche: searchText.trim().catch(""), da: z.literal("1").optional().catch(undefined) });

export default async function RecipesPage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  const i18n = await getI18n();
  const { t } = i18n;
  const { suche: search, da } = query.parse(await searchParams);
  const isAtHome = da !== undefined;
  const byStock = isAtHome ? await recipesByStock(ctx, search) : null;
  const recipes: (RecipeSummary | RecipeAtHome)[] = byStock?.recipes ?? (await listRecipes(ctx, search));
  const leftOut = byStock ? leftOutText(byStock.leftOut, i18n) : "";
  const lacksStock = byStock !== null && byStock.leftOut.withoutStock > 0;
  // Then the empty state has nothing else to say.
  const isWholeStory = recipes.length === 0 && !search && !lacksStock;
  if (recipes.length === 0 && !search && !leftOut) {
    return (
      <>
        <PageHeader title={t.recipes.title} />
        <Card>
          <EmptyState title={t.recipes.emptyTitle} text={t.recipes.emptyText}>
            <AddLink text={t.recipes.add} />
          </EmptyState>
        </Card>
      </>
    );
  }
  return (
    <>
      <PageHeader title={t.recipes.title} action={<AddLink text={t.recipes.addShort} label={t.recipes.add} />} />
      <div className="grid gap-6">
        <RecipeSearch search={search} isAtHome={isAtHome} />
        {recipes.length > 0 ? (
          <List>
            {recipes.map((recipe) => (
              <RecipeRow key={recipe.id} recipe={recipe} i18n={i18n} />
            ))}
          </List>
        ) : lacksStock && !search ? (
          <Card>
            <EmptyState title={t.recipes.nothingAtHomeTitle} text={t.recipes.nothingAtHomeText}>
              <Link href="/vorrat" className={buttonClass()}>
                {t.recipes.toStock}
              </Link>
            </EmptyState>
          </Card>
        ) : (
          <Card>
            <EmptyState title={t.recipes.nothingTitle} text={isWholeStory ? leftOut : fill(isAtHome ? t.recipes.nothingAtHomeFound : t.recipes.nothingText, { search })} />
          </Card>
        )}
        {leftOut && !isWholeStory && <p className="text-sm text-muted">{leftOut}</p>}
      </div>
    </>
  );
}

function AddLink({ text, label }: { text: string; label?: string }) {
  return (
    <Link href="/rezepte/neu" aria-label={label} className={buttonClass()}>
      <Plus className="size-5" aria-hidden="true" />
      {text}
    </Link>
  );
}

function RecipeRow({ recipe, i18n }: { recipe: RecipeSummary | RecipeAtHome; i18n: I18n }) {
  const { id, title, imageId, perServing, uncertain, hasIngredients } = recipe;
  const { t, locale } = i18n;
  const whole = (value: number) => formatNumber(value, locale, { maximumFractionDigits: 0 });
  return (
    <li className="@container">
      <Link href={`/rezepte/${id}`} className="flex items-center gap-4 p-3 -outline-offset-4 hover:bg-enamel-soft wide:p-4">
        <RecipePicture imageId={imageId} className="size-18 shrink-0 rounded-control @max-[16rem]:hidden" isSmall />
        <span className="grid min-w-0 grow gap-0.5">
          <span lang="de" className="font-semibold hyphens-auto">{title}</span>
          {"atHome" in recipe ? (
            <WhatIsThere atHome={recipe.atHome} i18n={i18n} />
          ) : hasIngredients && perServing ? (
            <>
              <span className="text-sm text-muted">
                {fill(t.goals.amounts.kcal, { amount: whole(perServing.macros.kcal) })}
                {" · "}
                {fill(t.goals.amounts.protein, { amount: whole(perServing.macros.protein) })}
              </span>
              {/* One is enough here. The page of the recipe has them all. */}
              <Doubts missing={perServing.missing} uncertain={perServing.missing > 0 ? 0 : uncertain} i18n={i18n} />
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

/** Instead of the values, of which one can be "missing" as well. */
function WhatIsThere({ atHome, i18n }: { atHome: RecipeAtHome["atHome"]; i18n: I18n }) {
  const { summary, gaps } = atHomeText(atHome, i18n);
  return (
    <span className="text-sm">
      {summary && <span className="block font-semibold text-enamel">{summary}</span>}
      {gaps && <span className="block text-muted">{gaps}</span>}
    </span>
  );
}
