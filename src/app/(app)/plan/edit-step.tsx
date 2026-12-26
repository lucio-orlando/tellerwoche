"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { FormState } from "@/forms/form-state";
import { useAction } from "@/forms/use-action";
import { type I18n, useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { leftoverAvailable } from "@/domain/portions";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { Button } from "@/ui/button";
import { SheetBody, SheetFooter, SheetHeader } from "@/ui/sheet";
import { deleteMealAction, type MealState, saveMealAction } from "./actions";
import { inputOf, type Plan, planOf, type When } from "./draft";
import { PlanFields, TextButton } from "./plan-fields";
import { eatersText, occasionsText, portions, whenText } from "./texts";
import { dayName, type Meal, type MealOf, type Person, type WeekData } from "./week-data";
import { DayField, SlotField } from "./when-field";

type EditStepProps = {
  week: WeekData;
  /** As it was when the sheet opened. Null for a new one. */
  meal: Meal | null;
  plan: Plan;
  when: When;
  onPlan: (plan: Plan) => void;
  onWhen: (when: When) => void;
  onChooseAgain: () => void;
  onPlanRest: (dish: MealOf<"recipe">) => void;
  onDone: (message: string, date: string) => void;
};

/** When it is, who eats and how much. */
export function EditStep({ week, meal, plan, when, onPlan, onWhen, onChooseAgain, onPlanRest, onDone }: EditStepProps) {
  const i18n = useI18n();
  const { t } = i18n;
  // What the next save replaces. Somebody else may have changed or deleted the meal since it was opened.
  const [based, setBased] = useState(meal && { id: meal.id, version: meal.version });
  const [untouched, setUntouched] = useState({ plan, when });
  const [isWhenOpen, setIsWhenOpen] = useState(meal !== null || plan.type === "leftover");
  const isChanged = plan !== untouched.plan || when !== untouched.when;

  const [state, save, isSaving] = useAction<MealState>(async (previous, form) => {
    const next = await saveMealAction(previous, form);
    if (!next.error) onDone(fill(based ? t.plan.done.saved : t.plan.done.planned, { when: whenText(when, i18n) }), when.date);
    if (next.stored !== undefined) setBased(next.stored && { id: next.stored.id, version: next.stored.version });
    return next;
  }, {});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!isSaving) save({ meal: JSON.stringify(inputOf(plan, when, based)) });
  };
  const { stored } = state;
  const loadStored = (now: Meal) => {
    const next = { plan: planOf(now), when: { date: now.date, slot: now.slot } };
    onPlan(next.plan);
    onWhen(next.when);
    setUntouched(next);
  };

  const isSettled = meal !== null && meal.status !== "planned";
  const isWithoutServings = plan.type === "recipe" && plan.recipe.servings === null;
  // Whoever has left can stay in a past meal, but never comes back into one.
  const people = week.people.filter(({ id, isRemoved }) => !isRemoved || meal?.eaters.some(({ personId }) => personId === id));
  const leftovers = week.days.flatMap(({ meals }) => meals).find(({ id }) => id === meal?.id)?.leftovers ?? meal?.leftovers ?? [];
  const isOtherRecipe = meal?.type === "recipe" && plan.type === "recipe" && plan.recipe.id !== meal.recipeId;
  const recipeId = plan.type === "recipe" ? plan.recipe.id : plan.type === "leftover" ? plan.source.recipeId : undefined;
  const canPlanRest = meal?.type === "recipe" && !isChanged && hasRest(meal);
  const title = titleOf(plan, i18n);

  const heading = useRef<HTMLFormElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <form ref={heading} tabIndex={-1} onSubmit={submit} className="contents" noValidate>
      <SheetHeader title={title} lang={plan.type === "note" ? undefined : "de"}>
        <p className="-mt-4 text-muted first-letter:uppercase">
          {whenText(when, i18n)}
          {plan.type === "leftover" && ` · ${fill(t.week.leftoverOf, { day: dayName(plan.source.date, i18n) })}`}
        </p>
      </SheetHeader>
      <SheetBody>
        <div className="grid gap-5">
          {isSettled && <p className="rounded-control bg-ground px-3.5 py-2.5">{t.plan.settled[meal.status as "cooked" | "skipped"]}</p>}
          {!isSettled && isWhenOpen && (
            <div className="grid gap-3">
              <DayField when={when} today={week.today} onChange={onWhen} />
              <SlotField when={when} onChange={onWhen} />
            </div>
          )}
          {isWithoutServings && !isSettled && (
            <p className="rounded-control bg-ground px-3.5 py-2.5">
              {t.plan.servingsGone}{" "}
              <Link href={`/rezepte/${plan.recipe.id}/pruefen`} className="font-semibold text-enamel underline underline-offset-4">
                {t.plan.enterServings}
              </Link>
            </p>
          )}
          {isOtherRecipe && leftovers.length > 0 && (
            <p className="rounded-control bg-ground px-3.5 py-2.5">{fill(t.plan.leftoversFollow, { when: occasionsText(leftovers, i18n) })}</p>
          )}
          <PlanFields plan={plan} people={people} isLocked={isSettled || isWithoutServings} onChange={onPlan} />
          <div className="flex flex-wrap items-center gap-x-6 border-t-2 border-ground pt-2">
            {!isSettled && !isWhenOpen && <TextButton onClick={() => setIsWhenOpen(true)}>{t.plan.changeWhen}</TextButton>}
            {!isSettled && meal?.type !== "leftover" && <TextButton onClick={onChooseAgain}>{t.plan.chooseAgain}</TextButton>}
            {recipeId && (
              <Link href={`/rezepte/${recipeId}`} className="flex min-h-11 items-center font-semibold text-enamel underline underline-offset-4">
                {t.plan.viewRecipe}
              </Link>
            )}
            {meal && !isSettled && <Remove meal={meal} leftovers={leftovers} onDone={onDone} />}
          </div>
        </div>
      </SheetBody>
      {!isSettled && (
        <SheetFooter>
          {state.error && !isSaving && (
            <div className="grid gap-2">
              <FormMessage tone="error">{t.errors[state.error]}</FormMessage>
              {stored && state.error === "mealConflict" && (
                <>
                  <p className="text-sm">{fill(t.plan.storedNow, { what: summaryOf({ ...stored, leftovers: [] }, week.people, i18n) })}</p>
                  <Button variant="secondary" onClick={() => loadStored({ ...stored, leftovers: [] })}>
                    {t.plan.loadStored}
                  </Button>
                </>
              )}
            </div>
          )}
          <div className="grid auto-cols-fr grid-flow-col gap-3">
            {canPlanRest && (
              <Button variant="secondary" onClick={() => onPlanRest(meal)}>
                {t.plan.planLeftover}
              </Button>
            )}
            <PendingButton type="submit" pending={isSaving}>
              {isSaving ? t.plan.pending : meal ? t.actions.save : t.plan.submit}
            </PendingButton>
          </div>
        </SheetFooter>
      )}
    </form>
  );
}

function titleOf(plan: Plan, { t }: I18n): string {
  if (plan.type === "note") return t.plan.note;
  if (plan.type === "leftover") return plan.source.title;
  return plan.type === "food" ? plan.food.title : plan.recipe.title;
}

const hasRest = ({ leftoverShare, leftoverTaken }: MealOf<"recipe">) => leftoverAvailable(leftoverShare, [leftoverTaken]) > 0;

/** What somebody else has made of the meal, in a few words. */
function summaryOf(meal: Meal, people: Person[], i18n: I18n): string {
  const cooked = meal.type === "recipe" && portions(i18n.t.recipes.servings, meal.servingsToCook, i18n);
  return [meal.title, whenText(meal, i18n), eatersText(meal, people, i18n), cooked].filter(Boolean).join(" · ");
}

type RemoveProps = { meal: Meal; leftovers: Meal["leftovers"]; onDone: (message: string, date: string) => void };

/** Asks first, and names the leftovers that go with a dish. */
function Remove({ meal, leftovers, onDone }: RemoveProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [isAsking, setIsAsking] = useState(false);
  const [state, remove, isRemoving] = useAction<FormState>(async (previous, form) => {
    const next = await deleteMealAction(previous, form);
    if (!next.error) onDone(fill(t.plan.done.removed, { title: meal.title }), meal.date);
    return next;
  }, {});
  const has = leftovers.length > 0;
  const forms = t.plan.removeWithLeftovers;
  const text = [
    fill(t.plan.removeText, { day: dayName(meal.date, i18n) }),
    has && fill(leftovers.length === 1 ? forms.one : forms.other, { when: occasionsText(leftovers, i18n) }),
  ];
  return (
    <>
      <button
        type="button"
        aria-disabled={isRemoving || undefined}
        onClick={() => !isRemoving && setIsAsking(true)}
        className="ml-auto flex min-h-11 items-center gap-2 rounded-control font-semibold text-danger"
      >
        <Trash2 className="size-5" aria-hidden="true" />
        {t.plan.remove}
      </button>
      {state.error && (
        <div className="w-full">
          <FormMessage tone="error">{t.errors[state.error]}</FormMessage>
        </div>
      )}
      <ConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title={fill(t.plan.removeTitle, { title: meal.title })}
        text={text.filter(Boolean).join(" ")}
        confirm={has ? t.plan.removeAll : t.plan.remove}
        tone="danger"
        onConfirm={() => remove({ id: meal.id, withLeftovers: has ? "yes" : "" })}
      />
    </>
  );
}
