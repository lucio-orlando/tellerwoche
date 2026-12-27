import { CalendarPlus, CookingPot, ExternalLink, ListChecks, Pencil } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { ActionButton } from "@/forms/action-button";
import { DoneMessage } from "@/forms/done-message";
import type { I18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import type { RecipeView } from "@/server/recipes";
import { buttonClass } from "@/ui/button";
import { PageHeader } from "@/ui/page-header";
import { Section } from "@/ui/section";
import { archiveAction, restoreAction } from "./actions";
import { LineSummary } from "../line-summary";
import { isOpen } from "../line-text";
import { Nutrition } from "../nutrition";
import { SettledLine } from "../settled-line";
import { openRecipe } from "./open-recipe";
import { canBePlanned, planHref } from "./plan-link";

type Params = { params: Promise<{ id: string }>; searchParams: Promise<unknown> };

export async function generateMetadata({ params }: Params) {
  return { title: (await openRecipe(await requireMember(), params)).title };
}

/** What was just completed elsewhere, see ./actions.ts. */
const query = z.object({ done: z.literal("recipeSaved").optional().catch(undefined) });

export default async function RecipePage({ params, searchParams }: Params) {
  const recipe = await openRecipe(await requireMember(), params);
  const i18n = await getI18n();
  const { t, locale } = i18n;
  const { done } = query.parse(await searchParams);
  const { servings } = recipe;
  return (
    <>
      <PageHeader
        title={recipe.title}
        lang="de"
        text={servings ? plural(t.recipes.servings, servings, locale) : t.recipes.noServings}
        back={{ href: "/rezepte", label: t.recipes.title }}
        action={
          <div className="flex flex-wrap gap-2 wide:gap-3">
            {recipe.ingredients.length + recipe.steps.length > 0 && (
              <Link href={`/rezepte/${recipe.id}/kochen`} className={buttonClass()}>
                <CookingPot className="size-5" aria-hidden="true" />
                {t.cooking.title}
              </Link>
            )}
            {canBePlanned(recipe) && (
              <Link href={planHref(recipe.id)} className={buttonClass("secondary")}>
                <CalendarPlus className="size-5" aria-hidden="true" />
                {t.recipe.plan}
              </Link>
            )}
            <Link href={`/rezepte/${recipe.id}/bearbeiten`} className={`${buttonClass("secondary")} max-wide:px-3`}>
              <Pencil className="size-5" aria-hidden="true" />
              <span className="sr-only wide:not-sr-only">{t.actions.edit}</span>
            </Link>
          </div>
        }
      />
      {done && (
        <div className="mb-6">
          <DoneMessage success={done} />
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 wide:grid-cols-[2fr_3fr]">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
          {recipe.imageId && (
            <img src={`/bilder/${recipe.imageId}`} alt="" className="aspect-4/3 w-full rounded-field border-2 border-line object-cover" />
          )}
          <NutritionSection recipe={recipe} i18n={i18n} />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <Ingredients recipe={recipe} i18n={i18n} />
          <Section title={t.recipe.steps}>
            {recipe.steps.length > 0 ? <Steps steps={recipe.steps} /> : <p className="text-muted">{t.recipe.noSteps}</p>}
          </Section>
          <Around recipe={recipe} i18n={i18n} />
        </div>
      </div>
    </>
  );
}

function NutritionSection({ recipe, i18n }: { recipe: RecipeView; i18n: I18n }) {
  const { t } = i18n;
  return (
    <Section title={recipe.perServing ? t.nutrition.perServing : t.nutrition.wholeRecipe}>
      <Nutrition recipe={recipe} i18n={i18n} />
      {!recipe.perServing && <p className="text-muted">{t.nutrition.needsServings}</p>}
    </Section>
  );
}

/** The wording of the recipe. How a line counts stands below it only as long as nobody has confirmed it. */
function Ingredients({ recipe, i18n }: { recipe: RecipeView; i18n: I18n }) {
  const { t, locale } = i18n;
  const open = recipe.ingredients.filter(isOpen).length;
  return (
    <Section title={t.recipe.ingredients}>
      {recipe.ingredients.length > 0 ? (
        <ul className="@container grid gap-3.5">
          {recipe.ingredients.map((line) => (
            // The wordings stand below each other, also beside the circle of an open line.
            <li key={line.id} className={`flex gap-3 @max-[15rem]:hyphens-auto ${open > 0 && !isOpen(line) ? "pl-8 @max-[11rem]:pl-0" : ""}`}>
              {isOpen(line) ? <LineSummary line={line} i18n={i18n} /> : <SettledLine line={line} i18n={i18n} />}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">{t.recipe.noIngredients}</p>
      )}
      <Link href={`/rezepte/${recipe.id}/pruefen`} className={buttonClass("secondary")}>
        <ListChecks className="size-5 shrink-0" aria-hidden="true" />
        {open > 0 ? plural(t.recipe.review, open, locale) : t.recipe.editIngredients}
      </Link>
    </Section>
  );
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="grid gap-4 max-[22rem]:hyphens-auto">
      {steps.map((step, index) => (
        <li key={index} className="flex gap-3">
          <span className="w-6 shrink-0 font-semibold text-ink tabular-nums" aria-hidden="true">
            {index + 1}
          </span>
          <span className="min-w-0">{step}</span>
        </li>
      ))}
    </ol>
  );
}

/** Where the recipe comes from, and how to put it away. */
function Around({ recipe: { id, sourceUrl, isArchived }, i18n: { t } }: { recipe: RecipeView; i18n: I18n }) {
  return (
    <div className="grid gap-4">
      {sourceUrl && (
        <a href={sourceUrl} rel="noreferrer noopener" className="inline-flex min-h-11 items-center gap-2 font-medium text-ink underline hyphens-auto">
          <ExternalLink className="size-5 shrink-0" aria-hidden="true" />
          {fill(t.recipe.source, { site: new URL(sourceUrl).hostname.replace(/^www\./, "") })}
        </a>
      )}
      <p className="text-sm text-muted">{isArchived ? t.recipe.archived : t.recipe.archiveText}</p>
      <ActionButton
        key={String(isArchived)}
        action={isArchived ? restoreAction : archiveAction}
        fields={{ recipeId: id }}
        label={isArchived ? t.recipe.restore : t.recipe.archive}
      />
    </div>
  );
}
