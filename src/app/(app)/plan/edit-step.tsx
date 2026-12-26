"use client";

import { unstable_rethrow } from "next/navigation";
import { type FormEvent, useState } from "react";
import type { MealStatus } from "@/domain/meal";
import { leftoverAvailable } from "@/domain/portions";
import { useAction } from "@/forms/use-action";
import { type I18n, useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { Button } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { SheetBody, SheetFooter, SheetHeader, useSheetLock } from "@/ui/sheet";
import { deleteMealAction, markMealAction, type MealState, saveMealAction } from "./actions";
import { inputOf, isSamePlan, type Plan, planOf, presentPlan, type When } from "./draft";
import { LeaveLink, Remove, StatusField } from "./meal-actions";
import { PlanFields, TextButton } from "./plan-fields";
import type { Done } from "./planner";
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
  /** The meal has another status, and there are changes that are not saved yet. */
  onMarked: (meal: Meal) => void;
  /** Starts again with what somebody else has made of the meal. */
  onLoad: (stored: Meal) => void;
  onChooseAgain: () => void;
  onPlanRest: (dish: MealOf<"recipe">) => void;
  onDone: (done: Done) => void;
};

const ACTIONS = { save: saveMealAction, remove: deleteMealAction, mark: markMealAction };
type Act = keyof typeof ACTIONS;

/** When it is, who eats and how much. */
export function EditStep({ week, meal, plan: chosen, when, onPlan, onWhen, onMarked, onLoad, onChooseAgain, onPlanRest, onDone }: EditStepProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { monday, today } = week;
  // What the next save replaces. Somebody else may have changed or deleted the meal since it was opened.
  const [based, setBased] = useState(meal && { id: meal.id, version: meal.version });
  const [isWhenOpen, setIsWhenOpen] = useState(meal !== null || chosen.type === "leftover");

  // Whoever has left stays in a meal of the past, but never comes back into one.
  const ate = (id: string) => when.date < today && meal?.eaters.some(({ personId }) => personId === id);
  const people = week.people.filter(({ id, isRemoved }) => !isRemoved || ate(id));
  const plan = presentPlan(chosen, (id) => people.some((person) => person.id === id));
  const isOtherPlan = meal !== null && !isSamePlan(plan, planOf(meal));
  const isUnsaved = meal === null || isOtherPlan || when.date !== meal.date || when.slot !== meal.slot;

  const [doing, setDoing] = useState<Act>("save");
  const [state, run, isBusy] = useAction<MealState>(async (previous, form) => {
    const act = String(form.get("act")) as Act;
    const next = await sent(() => ACTIONS[act](previous, form));
    if (act === "save" && next.stored !== undefined) setBased(next.stored && { id: next.stored.id, version: next.stored.version });
    if (!next.error) finish(act, String(form.get("status")) as MealStatus, next.stored);
    return next;
  }, {});
  const finish = (act: Act, status: MealStatus, stored: Meal | null | undefined) => {
    if (act === "remove") return onDone({ message: fill(t.plan.done.removed, { title: meal!.title }), date: null });
    if (act === "save") {
      return onDone({ message: fill(based ? t.plan.done.saved : t.plan.done.planned, { when: whenText(when, i18n, monday) }), date: when.date });
    }
    // Changes that wait to be saved should not go with it.
    if (isUnsaved && stored) {
      setBased({ id: stored.id, version: stored.version });
      return onMarked(stored);
    }
    onDone({ message: fill(t.plan.done[status], { when: whenText(meal!, i18n, monday) }), date: meal!.date });
  };
  const act = (kind: Act, fields: Record<string, string>) => {
    if (isBusy) return;
    setDoing(kind);
    run({ act: kind, ...fields });
  };
  useSheetLock(isBusy);
  /** Nothing changes while the server has not answered, or it would look saved without being so. */
  const unlessBusy = <T,>(change: (value: T) => void) => (value: T) => {
    if (!isBusy) change(value);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    act("save", { meal: JSON.stringify(inputOf(plan, when, based)) });
  };

  const isWithoutServings = plan.type === "recipe" && plan.recipe.servings === null;
  const leftovers = leftoversOf(week.days.flatMap(({ meals }) => meals).find(({ id }) => id === meal?.id) ?? meal);
  const isOtherRecipe = meal?.type === "recipe" && plan.type === "recipe" && plan.recipe.id !== meal.recipeId;
  const recipeId = plan.type === "recipe" ? plan.recipe.id : plan.type === "leftover" ? plan.source.recipeId : undefined;
  const canPlanRest = meal?.type === "recipe" && meal.status !== "skipped" && !isUnsaved && hasRest(meal);

  return (
    <form onSubmit={submit} className="contents" noValidate>
      <SheetHeader title={titleOf(plan, i18n)} lang={plan.type === "note" ? undefined : "de"}>
        <p className="-mt-4 text-muted first-letter:uppercase">
          {whenText(when, i18n, monday)}
          {plan.type === "leftover" && ` · ${fill(t.week.leftoverOf, { day: dayName(plan.source.date, i18n) })}`}
        </p>
      </SheetHeader>
      <SheetBody>
        <div aria-busy={isBusy} className="grid gap-5 aria-busy:pointer-events-none">
          {meal && (
            <div className="grid gap-2">
              <StatusField
                meal={meal}
                leftovers={leftovers}
                monday={monday}
                isPast={meal.date < today}
                onMark={(status, { removeLeftovers }) => act("mark", { id: meal.id, status, removeLeftovers: removeLeftovers ? "yes" : "" })}
              />
              <SettledText meal={meal} isOtherPlan={isOtherPlan} />
            </div>
          )}
          {isWhenOpen && (
            <div className="grid gap-3">
              <DayField when={when} today={today} onChange={unlessBusy(onWhen)} />
              <SlotField when={when} onChange={unlessBusy(onWhen)} />
            </div>
          )}
          {isWithoutServings && (
            <div className="rounded-control bg-ground px-3.5 pt-2.5">
              <p>{t.plan.servingsGone}</p>
              <LeaveLink href={`/rezepte/${plan.recipe.id}/pruefen`} isUnsaved={isUnsaved}>
                {t.plan.enterServings}
              </LeaveLink>
            </div>
          )}
          {isOtherRecipe && leftovers.length > 0 && (
            <p className="rounded-control bg-ground px-3.5 py-2.5">{fill(t.plan.leftoversFollow, { when: occasionsText(leftovers, i18n, monday) })}</p>
          )}
          <PlanFields plan={plan} people={people} isLocked={isWithoutServings} onChange={unlessBusy(onPlan)} />
          <div className="flex flex-wrap items-center gap-x-6 border-t-2 border-ground pt-2">
            {!isWhenOpen && <TextButton onClick={() => setIsWhenOpen(true)}>{t.plan.changeWhen}</TextButton>}
            {meal?.type !== "leftover" && <TextButton onClick={() => !isBusy && onChooseAgain()}>{t.plan.chooseAgain}</TextButton>}
            {recipeId && (
              <LeaveLink href={`/rezepte/${recipeId}`} isUnsaved={isUnsaved}>
                {t.plan.viewRecipe}
              </LeaveLink>
            )}
            {meal && (
              <Remove
                meal={meal}
                leftovers={leftovers}
                monday={monday}
                onRemove={({ withLeftovers }) =>
                  act("remove", { id: meal.id, version: String(meal.version), withLeftovers: withLeftovers ? "yes" : "" })
                }
              />
            )}
          </div>
        </div>
      </SheetBody>
      <SheetFooter>
        {state.error && !isBusy && (
          <div className="grid gap-2">
            <FormMessage tone="error">{t.errors[state.error]}</FormMessage>
            {state.stored && (
              <>
                <p className="text-sm">{fill(t.plan.storedNow, { what: summaryOf(state.stored, week, i18n) })}</p>
                <Button variant="secondary" onClick={() => onLoad(state.stored!)}>
                  {t.plan.loadStored}
                </Button>
              </>
            )}
          </div>
        )}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
          {canPlanRest && (
            <Button variant="secondary" onClick={() => !isBusy && onPlanRest(meal)}>
              {t.plan.planLeftover}
            </Button>
          )}
          <PendingButton type="submit" pending={isBusy}>
            {isBusy && doing === "save" ? t.plan.pending : meal ? t.actions.save : t.plan.submit}
          </PendingButton>
        </div>
      </SheetFooter>
    </form>
  );
}

/** Without a connection there is no answer, and what was typed must not be lost for that. */
async function sent(action: () => Promise<MealState>): Promise<MealState> {
  try {
    return await action();
  } catch (error) {
    // On the way to the login.
    unstable_rethrow(error);
    return { error: "unavailable" };
  }
}

/** What a meal that is no plan any more counts for, and what changing it does. */
function SettledText({ meal: { type, status }, isOtherPlan }: { meal: Meal; isOtherPlan: boolean }) {
  const { t } = useI18n();
  const texts = [
    status === "skipped" && t.plan.settled.skipped,
    // What a leftover needed was taken off with its dish, and nobody knows what is behind a note.
    status === "cooked" && (type === "recipe" || type === "food") && t.plan.settled.cooked,
    status === "cooked" && type !== "note" && isOtherPlan && t.correction.recalculated,
  ].filter(Boolean);
  return texts.map((text) => (
    <p key={String(text)} aria-live="polite" className="text-sm text-muted">
      {text}
    </p>
  ));
}

function titleOf(plan: Plan, { t }: I18n): string {
  if (plan.type === "note") return t.plan.note;
  if (plan.type === "leftover") return plan.source.title;
  return plan.type === "food" ? plan.food.title : plan.recipe.title;
}

const leftoversOf = (meal: Meal | null): When[] => (meal?.type === "recipe" ? meal.leftovers : []);
const hasRest = ({ leftoverShare, leftoverTaken }: MealOf<"recipe">) => leftoverAvailable(leftoverShare, [leftoverTaken]) > 0;

/** What somebody else has made of the meal, in a few words. */
function summaryOf(meal: Meal, { people, monday }: { people: Person[]; monday: string }, i18n: I18n): string {
  const cooked = meal.type === "recipe" && portions(i18n.t.recipes.servings, meal.servingsToCook, i18n);
  return [meal.title, whenText(meal, i18n, monday), eatersText(meal, people, i18n), cooked].filter(Boolean).join(" · ");
}
