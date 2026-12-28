import Link from "next/link";
import { z } from "zod";
import { todayInZurich } from "@/domain/dates";
import { fill, labelled } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { searchText } from "@/server/input";
import { rankRecipes } from "@/server/ranking";
import { nextDays } from "@/server/recipe-days";
import { listRecipes } from "@/server/recipes";
import { recipesByStock } from "@/server/suggestions";
import { buttonClass } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { PageHeader } from "@/ui/page-header";
import { AddLink } from "./add-link";
import { categoryOf } from "./address";
import { leftOutText } from "./at-home-text";
import { RecipePlates } from "./recipe-plates";
import { RecipeRanking, WithoutPlace } from "./recipe-ranking";
import { RecipeRows } from "./recipe-rows";
import { RecipesHeader } from "./recipes-header";

type Props = { searchParams: Promise<unknown> };

export async function generateMetadata({ searchParams }: Props) {
  const { t, locale } = await getI18n();
  const { nach: category } = query.parse(await searchParams);
  return { title: category ? labelled(t.recipes.title, t.categories.by[category], locale) : t.recipes.title };
}

const query = z.object({
  suche: searchText.trim().catch(""),
  da: z.literal("1").optional().catch(undefined),
  nach: z.unknown().optional().transform(categoryOf),
});

export default async function RecipesPage({ searchParams }: Props) {
  const ctx = await requireMember();
  const i18n = await getI18n();
  const { t } = i18n;
  const { suche: search, da, nach: category } = query.parse(await searchParams);
  const byStock = da ? await recipesByStock(ctx, search) : null;
  const recipes = byStock?.recipes ?? (await listRecipes(ctx, search));
  const leftOut = byStock ? leftOutText(byStock.leftOut, i18n) : "";
  if (recipes.length === 0 && !search && !leftOut) {
    return (
      <>
        <PageHeader title={t.recipes.title} isPlace />
        <EmptyState title={t.recipes.emptyTitle} text={t.recipes.emptyText}>
          <AddLink text={t.recipes.add} />
        </EmptyState>
      </>
    );
  }
  const ranking = category && (await rankRecipes(ctx, category));
  const listed = new Set(recipes.map(({ id }) => id));
  const places = ranking?.places.filter(({ item }) => listed.has(item.id)) ?? [];
  const withoutPlace = ranking?.leftOut.filter(({ id }) => listed.has(id)) ?? [];
  const today = todayInZurich();
  const plan = { today, days: await nextDays(ctx, recipes.map(({ id }) => id), today) };
  const needsStock = recipes.length === 0 && !search && byStock !== null && byStock.leftOut.withoutStock > 0;
  // Whether the recipes that were left out are the only reason for an empty list.
  const isWholeStory = recipes.length === 0 && !search && !needsStock;
  return (
    <>
      <RecipesHeader wanted={{ search, isAtHome: byStock !== null, category }} isAddingQuiet={needsStock} i18n={i18n} />
      <div className="grid gap-6">
        {category && places.length > 0 ? (
          <>
            <RecipeRanking
              category={category}
              places={places}
              highest={Math.max(...ranking!.places.map(({ value }) => value))}
              atHome={byStock && new Map(byStock.recipes.map(({ id, atHome }) => [id, atHome]))}
              plan={plan}
              i18n={i18n}
            />
            <p className="max-w-prose text-sm text-muted">{t.ranking.meaning[category]}</p>
          </>
        ) : category && recipes.length > 0 ? (
          <EmptyState title={ranking!.places.length > 0 ? t.ranking.noneOfThese : t.ranking.nothingTitle} text={t.ranking.nothingText} />
        ) : recipes.length > 0 ? (
          byStock ? <RecipeRows recipes={byStock.recipes} plan={plan} i18n={i18n} /> : <RecipePlates recipes={recipes} plan={plan} i18n={i18n} />
        ) : needsStock ? (
          <EmptyState title={t.recipes.nothingAtHomeTitle} text={t.recipes.nothingAtHomeText}>
            <Link href="/vorrat" className={buttonClass()}>
              {t.recipes.toStock}
            </Link>
          </EmptyState>
        ) : (
          <EmptyState title={t.recipes.nothingTitle} text={isWholeStory ? leftOut : fill(byStock ? t.recipes.nothingAtHomeFound : t.recipes.nothingText, { search })} />
        )}
        {category && withoutPlace.length > 0 && <WithoutPlace category={category} recipes={withoutPlace} i18n={i18n} />}
        {leftOut && !isWholeStory && <p className="text-sm text-muted">{leftOut}</p>}
      </div>
    </>
  );
}
