import Link from "next/link";
import { z } from "zod";
import { todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { searchText } from "@/server/input";
import { nextDays } from "@/server/recipe-days";
import { listRecipes } from "@/server/recipes";
import { recipesByStock } from "@/server/suggestions";
import { buttonClass } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { PageHeader } from "@/ui/page-header";
import { AddLink } from "./add-link";
import { leftOutText } from "./at-home-text";
import { RecipePlates } from "./recipe-plates";
import { RecipeRows } from "./recipe-rows";
import { RecipesHeader } from "./recipes-header";

export const generateMetadata = async () => ({ title: (await getI18n()).t.recipes.title });

const query = z.object({ suche: searchText.trim().catch(""), da: z.literal("1").optional().catch(undefined) });

export default async function RecipesPage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  const i18n = await getI18n();
  const { t } = i18n;
  const { suche: search, da } = query.parse(await searchParams);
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
  const today = todayInZurich();
  const plan = { today, days: await nextDays(ctx, recipes.map(({ id }) => id), today) };
  const needsStock = recipes.length === 0 && !search && byStock !== null && byStock.leftOut.withoutStock > 0;
  // Whether the recipes that were left out are the only reason for an empty list.
  const isWholeStory = recipes.length === 0 && !search && !needsStock;
  return (
    <>
      <RecipesHeader search={search} isAtHome={byStock !== null} isAddingQuiet={needsStock} i18n={i18n} />
      <div className="grid gap-6">
        {recipes.length > 0 ? (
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
        {leftOut && !isWholeStory && <p className="text-sm text-muted">{leftOut}</p>}
      </div>
    </>
  );
}
