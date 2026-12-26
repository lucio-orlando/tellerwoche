"use client";

import { Apple, NotebookPen, Search } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { type I18n, useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { buttonClass, Button } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { SheetBody, SheetFooter, SheetHeader } from "@/ui/sheet";
import type { LeftoverChoice, RecipeChoice } from "@/server/meal-choices";
import { RecipePicture } from "../rezepte/recipe-picture";
import { type Plan, planLeftover, planNote, planRecipe, type When } from "./draft";
import { servingsOf } from "@/domain/dividing";
import { known, portions } from "./texts";
import { useChoices } from "./use-choices";
import { dayName, type Person } from "./week-data";
import { SlotField } from "./slot-field";

type ChooseStepProps = {
  title: string;
  when: When;
  people: Person[];
  /** A dish with planned leftovers can only become another dish, and a stored meal never a leftover. */
  offers: { leftovers: boolean; others: boolean };
  onWhen: (when: When) => void;
  onChoose: (plan: Plan) => void;
  onFood: () => void;
};

/** What there will be: something that is left over, a recipe, a single food or a note. */
export function ChooseStep({ title, when, people, offers, onWhen, onChoose, onFood }: ChooseStepProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [typed, setTyped] = useState("");
  const search = typed.trim();
  const { results, retry } = useChoices(when.date, search);
  const choices = results?.choices;
  const recipes = choices?.recipes ?? [];
  const isMatch = (name: string) => name.toLowerCase().includes((results?.search ?? "").toLowerCase());
  const leftovers = offers.leftovers ? (choices?.leftovers ?? []).filter((leftover) => isMatch(leftover.title)) : [];
  const isNothing = choices && recipes.length === 0;
  const note = (text: string) => onChoose(planNote(text, people));
  return (
    <>
      <SheetHeader title={title}>
        <SlotField when={when} onChange={onWhen} />
        <label className="flex items-center rounded-control border-2 border-outline outline-enamel has-focus:outline-3 has-focus:outline-offset-1">
          <Search className="ml-3 size-5 shrink-0 text-muted" aria-hidden="true" />
          <span className="sr-only">{t.plan.search}</span>
          <input
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={200}
            placeholder={t.plan.search}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            className="min-h-11 w-full min-w-0 bg-transparent px-2.5 outline-none placeholder:text-muted"
          />
        </label>
      </SheetHeader>
      <SheetBody>
        <div className="grid gap-5">
          {results && !choices && (
            <div className="grid justify-items-start gap-3">
              <FormMessage tone="error">{t.plan.choicesFailed}</FormMessage>
              <Button variant="secondary" onClick={retry}>
                {t.plan.tryAgain}
              </Button>
            </div>
          )}
          {leftovers.length > 0 && (
            <Offers title={t.plan.leftovers}>
              {leftovers.map((leftover) => (
                <Offer
                  key={leftover.mealId}
                  title={leftover.title}
                  imageId={leftover.imageId}
                  text={leftoverText(leftover, i18n)}
                  onChoose={() => onChoose(planLeftover(leftover, people))}
                />
              ))}
            </Offers>
          )}
          {recipes.length > 0 && (
            <Offers title={leftovers.length > 0 ? t.plan.recipes : undefined}>
              {recipes.map((recipe) => (
                <Offer
                  key={recipe.id}
                  title={recipe.title}
                  imageId={recipe.imageId}
                  text={recipeText(recipe, i18n)}
                  {...(recipe.servings ? { onChoose: () => onChoose(planRecipe(recipe, people)) } : { href: `/rezepte/${recipe.id}/pruefen` })}
                />
              ))}
            </Offers>
          )}
          {isNothing && (
            <div className="grid justify-items-start gap-3">
              <p aria-live="polite" className="text-muted">
                {results.search ? fill(t.plan.nothing, { search: results.search }) : t.plan.noRecipes}
              </p>
              {results.search && offers.others && (
                <Button variant="secondary" onClick={() => note(results.search)}>
                  {fill(t.plan.asNote, { search: results.search })}
                </Button>
              )}
              <Link href="/rezepte/neu" replace className={buttonClass("secondary")}>
                {t.recipes.add}
              </Link>
            </div>
          )}
        </div>
      </SheetBody>
      {offers.others && (
        <SheetFooter>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] gap-3">
            <Button variant="secondary" onClick={onFood}>
              <Apple className="size-5 shrink-0" aria-hidden="true" />
              {t.plan.food}
            </Button>
            <Button variant="secondary" onClick={() => note("")}>
              <NotebookPen className="size-5 shrink-0" aria-hidden="true" />
              {t.plan.note}
            </Button>
          </div>
        </SheetFooter>
      )}
    </>
  );
}

function leftoverText({ available, servingsToCook, date }: LeftoverChoice, i18n: I18n): string {
  const { t } = i18n;
  return fill(t.plan.leftoverFrom, { portions: portions(t.recipes.servings, servingsOf(available, servingsToCook), i18n), day: dayName(date, i18n) });
}

function recipeText({ servings, kcalPerServing, missing }: RecipeChoice, i18n: I18n): string {
  const { t } = i18n;
  if (!servings) return t.plan.needsServings;
  const amount = kcalPerServing !== null && known(kcalPerServing, missing === 0, i18n);
  return amount ? fill(t.plan.kcalPerServing, { amount }) : "";
}

function Offers({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div>
      {title && <h3 className="mb-1 font-semibold">{title}</h3>}
      <ul className="-mx-2">{children}</ul>
    </div>
  );
}

type OfferProps = { title: string; imageId: string | null; text: string; onChoose?: () => void; href?: string };

function Offer({ title, imageId, text, onChoose, href }: OfferProps) {
  const className = "flex w-full items-center gap-3 rounded-control px-2 py-2 text-left hover:bg-enamel-soft active:bg-enamel-soft";
  const content = (
    <>
      <RecipePicture imageId={imageId} isSmall className="size-14 shrink-0 rounded-control @max-[14rem]:hidden" />
      <span className="min-w-0">
        <span lang="de" className="block font-semibold hyphens-auto [font-stretch:88%]">
          {title}
        </span>
        {text && <span className="block text-sm text-muted">{text}</span>}
      </span>
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} replace className={className}>
          {content}
        </Link>
      ) : (
        <button type="button" onClick={onChoose} className={className}>
          {content}
        </button>
      )}
    </li>
  );
}
