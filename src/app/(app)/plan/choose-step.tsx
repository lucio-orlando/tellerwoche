"use client";

import { Apple, ArrowUp, NotebookPen } from "lucide-react";
import Link from "next/link";
import { type ComponentProps, type ReactNode, type Ref, useRef, useState } from "react";
import { type I18n, useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { buttonClass, Button } from "@/ui/button";
import { DishPlate } from "@/ui/dish-plate";
import { FormMessage } from "@/ui/form-message";
import { LoadingState } from "@/ui/loading-state";
import { filledPillClass } from "@/ui/pill";
import { SearchField } from "@/ui/search-field";
import { SheetBody, SheetFooter, SheetHeader } from "@/ui/sheet";
import type { LeftoverChoice, RecipeChoice } from "@/server/meal-choices";
import { type Plan, planLeftover, planNote, planRecipe, type When } from "./draft";
import { servingsOf } from "@/domain/dividing";
import type { Titled } from "@/domain/translation";
import { known, portions } from "./texts";
import { reasonsText } from "./reasons-text";
import type { Table } from "./table";
import { useChoices } from "./use-choices";
import { useSuggestions } from "./use-suggestions";
import { dayName, type Person } from "./week-data";
import { SlotField } from "./slot-field";

/** The question, and the day it is about. */
export type Head = Pick<ComponentProps<typeof SheetHeader>, "title" | "above" | "day">;

type ChooseStepProps = {
  head: Head;
  when: When;
  people: Person[];
  viewerId: string;
  /** The stored meal that becomes something else. */
  mealId?: string;
  /** Who eats how much of it, if somebody has said so already. */
  table?: Table;
  /** A dish with planned leftovers can only become another dish, and a stored meal never a leftover. */
  offers: { leftovers: boolean; others: boolean };
  onWhen: (when: When) => void;
  onChoose: (plan: Plan) => void;
  onFood: () => void;
};

/** What there will be: something that is left over, a recipe, a single food or a note. */
export function ChooseStep({ head, when, people, viewerId, mealId, table, offers, onWhen, onChoose, onFood }: ChooseStepProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const search = typed.trim();
  const { results, retry } = useChoices(when.date, search);
  const choices = results?.choices;
  const recipes = choices?.recipes ?? [];
  const list = useRef<HTMLDivElement>(null);
  const suggestedHeading = useRef<HTMLHeadingElement>(null);
  const { suggestions, isAbove, keepRows } = useSuggestions({ ...when, insteadOf: mealId, table: table && seatsOf(table) }, list, Boolean(choices));
  // Whoever searches knows what they want.
  const suggested = search || results?.search ? [] : suggestions;
  const company = { people, eaters: table?.eaters ?? people.map(({ id }) => id), viewerId };
  const isMatch = (name: string) => name.toLowerCase().includes((results?.search ?? "").toLowerCase());
  const leftovers = offers.leftovers ? (choices?.leftovers ?? []).filter((leftover) => isMatch(leftover.title)) : [];
  const isNothing = choices && recipes.length === 0;
  const showSuggestions = () => {
    // The button is about to go, and must not take the focus along.
    suggestedHeading.current?.focus({ preventScroll: true });
    suggestedHeading.current?.scrollIntoView();
  };
  const note = (text: string) => onChoose(planNote(text, people));
  return (
    <>
      <SheetHeader {...head}>
        <SlotField when={when} onChange={(next) => keepRows(field.current, () => onWhen(next))} />
      </SheetHeader>
      {/* It stays in sight. The mark takes its place from the field, so that nothing below it moves. */}
      <div className="flex gap-2 px-4 pt-4 pb-2 sheet-low:pt-3 sheet-low:pb-1 wide:px-6">
        <div className="min-w-0 grow">
          <SearchField ref={field} label={t.plan.search} value={typed} onChange={setTyped} />
        </div>
        {isAbove && suggested.length > 0 && <MarkAbove text={t.suggestions.title} onShow={showSuggestions} />}
      </div>
      <SheetBody>
        <div className="-mt-1 grid gap-5 sheet-low:-mt-3 sheet-low:gap-3">
          {!results && <LoadingState />}
          {results && !choices && (
            <div className="grid justify-items-start gap-3">
              <FormMessage tone="error">{t.plan.choicesFailed}</FormMessage>
              <Button variant="secondary" onClick={retry}>
                {t.plan.tryAgain}
              </Button>
            </div>
          )}
          {suggested.length > 0 && (
            <Offers title={t.suggestions.title} headingRef={suggestedHeading}>
              {suggested.map(({ recipe, reasons }) => {
                const why = reasonsText(reasons, company, i18n);
                return (
                  <Offer
                    key={recipe.id}
                    title={recipe.title}
                    titleLang={recipe.titleLang}
                    imageId={recipe.imageId}
                    reasons={why.reasons}
                    text={why.gaps}
                    onChoose={() => onChoose(planRecipe(recipe, people))}
                  />
                );
              })}
            </Offers>
          )}
          {recipes.length + leftovers.length > 0 && (
            <div ref={list} className="grid content-start gap-5">
              {leftovers.length > 0 && (
                <Offers title={t.plan.leftovers}>
                  {leftovers.map((leftover) => (
                    <Offer
                      key={leftover.mealId}
                      title={leftover.title}
                      titleLang={leftover.titleLang}
                      imageId={leftover.imageId}
                      text={leftoverText(leftover, i18n)}
                      onChoose={() => onChoose(planLeftover(leftover, people))}
                    />
                  ))}
                </Offers>
              )}
              {recipes.length > 0 && (
                <Offers title={leftovers.length + suggested.length > 0 ? t.plan.recipes : undefined}>
                  {recipes.map((recipe) => (
                    <Offer
                      key={recipe.id}
                      title={recipe.title}
                      titleLang={recipe.titleLang}
                      imageId={recipe.imageId}
                      text={recipeText(recipe, i18n)}
                      {...(recipe.servings ? { onChoose: () => onChoose(planRecipe(recipe, people)) } : { href: `/rezepte/${recipe.id}/pruefen` })}
                    />
                  ))}
                </Offers>
              )}
            </div>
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

const seatsOf = ({ eaters, guests, cooked, byHand }: Table) => ({ eaters, guests, servingsToCook: cooked, shares: byHand?.shares });

/** Leads to what has appeared above the rows in view. Where there is little room, the arrow has to do. */
function MarkAbove({ text, onShow }: { text: string; onShow: () => void }) {
  return (
    <button
      type="button"
      onClick={onShow}
      className={`${filledPillClass} flex min-w-11 shrink-0 items-center justify-center gap-1.5 px-3 whitespace-nowrap`}
    >
      <ArrowUp className="size-5 shrink-0" aria-hidden="true" />
      <span className="@max-[22rem]:sr-only">{text}</span>
    </button>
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

function Offers({ title, headingRef, children }: { title?: string; headingRef?: Ref<HTMLHeadingElement>; children: ReactNode }) {
  return (
    <div>
      {title && (
        <h3 ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="mb-1 scroll-mt-4 text-sm leading-5 font-bold text-muted outline-none">
          {title}
        </h3>
      )}
      <ul className="-mx-2">{children}</ul>
    </div>
  );
}

type OfferProps = Titled & { imageId: string | null; reasons?: string; text: string; onChoose?: () => void; href?: string };

/** Its lines are whole pixels high with every size of text, or suggestions that come late would move the list by half a one. */
function Offer({ title, titleLang, imageId, reasons, text, onChoose, href }: OfferProps) {
  const className = "flex min-h-18 w-full items-center gap-3.5 rounded-field px-2 py-1.5 text-left hover:bg-quiet active:bg-quiet";
  const content = (
    <>
      <DishPlate imageId={imageId} title={title} isSmall className="size-15 @max-[14rem]:hidden" />
      <span className="min-w-0">
        <span lang={titleLang} className="block text-row leading-[1.2] font-semibold hyphens-auto">
          {title}
        </span>
        {reasons && <span className="block text-sm leading-5 font-semibold text-ink">{reasons}</span>}
        {text && <span className="block text-sm leading-5 text-muted">{text}</span>}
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
