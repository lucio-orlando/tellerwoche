"use client";

import { CalendarPlus, ChevronRight, CircleCheck } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import type { IngredientView, RecipeView } from "@/server/recipes";
import { buttonClass } from "@/ui/button";
import { List } from "@/ui/list";
import { ListHeading } from "@/ui/list-heading";
import { Section } from "@/ui/section";
import type { FoodOption } from "../../food-option";
import { LineSummary } from "../../line-summary";
import { isOpen } from "../../line-text";
import { canBePlanned, planHref } from "../plan-link";
import { AddLine } from "./add-line";
import { LineCard } from "./line-card";
import { ServingsForm } from "./servings-form";

type ReviewProps = {
  recipe: RecipeView;
  /** The foods of the lines. */
  foods: FoodOption[];
  notice: ReactNode;
  nutrition: ReactNode;
};

/**
 * One line at a time, always at the same place. After an answer the next open line comes by itself,
 * and the lists below lead to every other one.
 */
export function Review({ recipe, foods, notice, nutrition }: ReviewProps) {
  const { t, locale } = useI18n();
  const { ingredients } = recipe;
  // The line that somebody chose or is about to save. It stays, even if another person answers it meanwhile.
  const [chosenId, setChosenId] = useState<string>();
  const [later, setLater] = useState<string[]>([]);
  const [hasStarted, setHasStarted] = useState(false);

  const open = ingredients.filter(isOpen);
  const next = open.find(({ id }) => !later.includes(id)) ?? later.flatMap((id) => open.find((line) => line.id === id) ?? [])[0];
  const current = ingredients.find(({ id }) => id === chosenId) ?? next;
  const choose = (id?: string) => {
    setHasStarted(true);
    setChosenId(id);
  };
  const postpone = (id: string) => {
    setLater([...later.filter((other) => other !== id), id]);
    choose();
  };
  const needsServings = recipe.servings === null;
  const isPlannable = canBePlanned(recipe);
  const others = (lines: IngredientView[]) => lines.filter((line) => line !== current);

  return (
    <div className="grid items-start gap-10 wide:grid-cols-2">
      <div className="grid gap-10">
        {needsServings && <ServingsForm recipe={recipe} />}
        {notice}
        {current ? (
          <LineCard
            // A new card for every line, so that nothing typed for one ends up in the next.
            key={current.id}
            recipeId={recipe.id}
            line={current}
            foods={foods}
            canRename={recipe.sourceUrl === null}
            takesFocus={hasStarted}
            isQuiet={needsServings}
            progress={open.length > 0 ? plural(t.review.open, open.length, locale) : undefined}
            onSend={() => choose(current.id)}
            onDone={() => choose()}
            onLater={open.length > 1 && isOpen(current) ? () => postpone(current.id) : undefined}
          />
        ) : (
          ingredients.length > 0 && (
            <Section title={t.review.allDone} text={t.review.allDoneText} icon={CircleCheck}>
              <div className="@container">
                {/* With very large text, the words need all the room on a small phone. */}
                <div className="flex flex-wrap gap-3 *:grow @max-[8rem]:[&_svg]:hidden">
                  {isPlannable && (
                    <Link href={planHref(recipe.id)} className={buttonClass()}>
                      <CalendarPlus className="size-5" aria-hidden="true" />
                      {t.recipe.plan}
                    </Link>
                  )}
                  <Link href={`/rezepte/${recipe.id}`} className={buttonClass(isPlannable || needsServings ? "secondary" : "primary")}>
                    {t.review.toRecipe}
                  </Link>
                </div>
              </div>
            </Section>
          )
        )}
        <Section title={recipe.perServing ? t.nutrition.perServing : t.nutrition.wholeRecipe}>{nutrition}</Section>
      </div>
      <div className="grid gap-10">
        <LineList title={t.review.openList} lines={others(open)} onChoose={choose} />
        <LineList title={t.review.done} lines={others(ingredients.filter((line) => !isOpen(line)))} onChoose={choose} />
        <AddLine recipeId={recipe.id} onAdded={choose} />
      </div>
    </div>
  );
}

type LineListProps = { title: string; lines: IngredientView[]; onChoose: (id: string) => void };

function LineList({ title, lines, onChoose }: LineListProps) {
  const i18n = useI18n();
  if (lines.length === 0) return null;
  return (
    <section>
      <ListHeading>{title}</ListHeading>
      <List>
        {lines.map((line) => (
          <li key={line.id}>
            <button
              type="button"
              onClick={() => onChoose(line.id)}
              className="flex min-h-16 w-full items-start gap-3 px-4 py-2.5 text-left -outline-offset-4 hover:bg-quiet wide:px-5"
            >
              <LineSummary line={line} i18n={i18n} />
              <ChevronRight className="size-5 shrink-0 self-center text-muted" aria-hidden="true" />
            </button>
          </li>
        ))}
      </List>
    </section>
  );
}
