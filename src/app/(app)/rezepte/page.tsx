import { Check, ChevronRight, Plus, Refrigerator } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import type { I18n } from "@/i18n/client";
import { fill, formatNumber, plural } from "@/i18n/format";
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
import { atHomeText } from "./at-home-text";
import { Doubts } from "./nutrition";
import { RecipePicture } from "./recipe-picture";
import { SearchField } from "./search-field";

export const generateMetadata = async () => ({ title: (await getI18n()).t.recipes.title });

const query = z.object({ suche: searchText.trim().catch(""), da: z.literal("1").optional().catch(undefined) });

export default async function RecipesPage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  const i18n = await getI18n();
  const { t } = i18n;
  const { suche: search, da } = query.parse(await searchParams);
  const isAtHome = da !== undefined;
  const recipes: (RecipeSummary | RecipeAtHome)[] = await (isAtHome ? recipesByStock : listRecipes)(ctx, search);
  const add = (
    <Link href="/rezepte/neu" className={buttonClass()}>
      <Plus className="size-5" aria-hidden="true" />
      {t.recipes.add}
    </Link>
  );
  if (recipes.length === 0 && !search && !isAtHome) {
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
        <div className="grid justify-items-start gap-3 *:first:w-full">
          <SearchField search={search} isAtHome={isAtHome} />
          <AtHomeFilter search={search} isOn={isAtHome} i18n={i18n} />
        </div>
        {recipes.length > 0 ? (
          <List>
            {recipes.map((recipe) => (
              <RecipeRow key={recipe.id} recipe={recipe} i18n={i18n} />
            ))}
          </List>
        ) : isAtHome && !search ? (
          <Card>
            <EmptyState title={t.recipes.nothingAtHomeTitle} text={t.recipes.nothingAtHomeText}>
              <Link href="/vorrat" className={buttonClass()}>
                {t.recipes.toStock}
              </Link>
            </EmptyState>
          </Card>
        ) : (
          <Card>
            <EmptyState title={t.recipes.nothingTitle} text={fill(isAtHome ? t.recipes.nothingAtHomeFound : t.recipes.nothingText, { search })} />
          </Card>
        )}
      </div>
    </>
  );
}

/** A link, as the list comes from the server, and so that going back leads to where one was. */
function AtHomeFilter({ search, isOn, i18n: { t } }: { search: string; isOn: boolean; i18n: I18n }) {
  const query = new URLSearchParams({ ...(!isOn && { da: "1" }), ...(search && { suche: search }) });
  const Icon = isOn ? Check : Refrigerator;
  return (
    <>
      <Link
        href={`/rezepte?${query}`}
        scroll={false}
        aria-current={isOn || undefined}
        className="flex min-h-11 items-center gap-2 rounded-control border-2 border-outline px-3 py-1 font-semibold hover:bg-enamel-soft aria-[current]:border-enamel aria-[current]:bg-enamel-soft"
      >
        <Icon className="size-5 shrink-0 text-enamel" aria-hidden="true" />
        {t.recipes.atHome}
      </Link>
      {isOn && <p className="text-sm text-muted">{t.recipes.atHomeHint}</p>}
    </>
  );
}

function RecipeRow({ recipe, i18n }: { recipe: RecipeSummary | RecipeAtHome; i18n: I18n }) {
  const { id, title, imageId, servings, perServing, uncertain, hasIngredients } = recipe;
  const { t, locale } = i18n;
  const whole = (value: number) => formatNumber(value, locale, { maximumFractionDigits: 0 });
  return (
    <li>
      <Link href={`/rezepte/${id}`} className="flex items-center gap-4 p-3 -outline-offset-4 hover:bg-enamel-soft wide:p-4">
        <RecipePicture imageId={imageId} className="size-18 shrink-0 rounded-control" isSmall />
        <span className="grid min-w-0 grow gap-0.5">
          <span className="font-semibold">{title}</span>
          {"atHome" in recipe ? (
            <WhatIsThere atHome={recipe.atHome} i18n={i18n} />
          ) : hasIngredients && perServing ? (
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
