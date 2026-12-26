"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { isPlannable, type MealStatus } from "@/domain/meal";
import { leftoverAvailable } from "@/domain/portions";
import { type I18n, useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { Button } from "@/ui/button";
import { DayField } from "@/ui/day-field";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { SheetBody, SheetFooter, SheetHeader, useSheetLock } from "@/ui/sheet";
import { deleteMealAction, markMealAction, type MealState, saveMealAction } from "./actions";
import { factsOf, inputOf, isSamePlan, type Plan, planOf, presentPlan, type SaveTarget, shownFigures, type When } from "./draft";
import { LeaveLink, Remove, StatusField } from "./meal-actions";
import { PlanFields, TextButton } from "./plan-fields";
import type { Done } from "./planner";
import { SlotField } from "./slot-field";
import { eatersText, occasionsText, portions, whenText } from "./texts";
import { dayName, type Meal, type MealOf, type Person, type WeekData } from "./week-data";

type EditStepProps = {
  week: WeekData;
  /** As it was when the sheet opened. Null for a new one. */
  meal: Meal | null;
  /** The ID under which it is saved as a new one, and whether that was tried before. */
  fresh: Extract<SaveTarget, { newId: string }>;
  plan: Plan;
  when: When;
  onPlan: (plan: Plan) => void;
  onWhen: (when: When) => void;
  /** Somebody has tried to save it as a new one. */
  onSent: () => void;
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
/** After that, somebody in front of a phone thinks that nothing happens any more. */
const PATIENCE_MS = 10_000;

/** When it is, who eats and how much. */
export function EditStep({
  week, meal, fresh, plan: chosen, when, onPlan, onWhen, onSent, onMarked, onLoad, onChooseAgain, onPlanRest, onDone,
}: EditStepProps) {
  const router = useRouter();
  const i18n = useI18n();
  const { t } = i18n;
  const { monday, today } = week;
  // What the next save replaces. Somebody else may have changed or deleted the meal since it was opened.
  const [based, setBased] = useState(meal && { id: meal.id, version: meal.version });
  const [isWhenOpen, setIsWhenOpen] = useState(meal !== null || chosen.type === "leftover");

  // Whoever has left stays in a meal of the past, but never comes back into one.
  const isPast = when.date < today;
  const ate = (id: string) => isPast && meal?.eaters.some(({ personId }) => personId === id);
  const people = week.people.filter(({ id, isRemoved }) => !isRemoved || ate(id));
  const { plan: certain, staysCooked, isPlannedAgain } = factsOf(chosen, meal, when.date, today);
  const plan = presentPlan(certain, (id) => people.some((person) => person.id === id));
  const isOtherPlan = meal !== null && !isSamePlan(plan, planOf(meal));
  const isUnsaved = meal === null || isOtherPlan || when.date !== meal.date || when.slot !== meal.slot;

  const [doing, setDoing] = useState<Act | null>(null);
  const [state, setState] = useState<MealState>({});
  const isBusy = doing !== null;
  const finish = (act: Act, status: MealStatus, stored: Meal | null | undefined) => {
    if (act === "remove" || (act === "mark" && !stored)) return onDone({ message: fill(t.plan.done.removed, { title: meal!.title }), date: null });
    if (act === "save") {
      return onDone({ message: fill(based ? t.plan.done.saved : t.plan.done.planned, { when: whenText(when, i18n, monday) }), date: when.date });
    }
    // Changes that wait to be saved should not go with it.
    if (isUnsaved) {
      setBased({ id: stored!.id, version: stored!.version });
      return onMarked(stored!);
    }
    const done = fill(doneText(status, meal!, i18n), { when: whenText(meal!, i18n, monday) });
    onDone({ message: stored!.usedStock ? fill(t.plan.done.usedStock, { done }) : done, date: meal!.date });
  };
  // Not as an action of React: that would stay pending as long as the router waits for an answer that never comes.
  const act = async (kind: Act, fields: Record<string, string>) => {
    if (isBusy) return;
    setDoing(kind);
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    const next = await answered(ACTIONS[kind]({}, form));
    if (next === "leaving") return;
    if (next === "late") {
      // Going to where we are takes the place of what the router is waiting for, or everything else would wait too.
      router.replace(`${location.pathname}${location.search}`, { scroll: false });
    }
    const answer: MealState = next === "late" ? { error: "unavailable" } : next;
    setDoing(null);
    setState(answer);
    // After a conflict, the next save replaces what is there now. A meal that is gone is planned again.
    if (answer.stored === null) setBased(null);
    else if (kind === "save" && answer.stored) setBased({ id: answer.stored.id, version: answer.stored.version });
    if (!answer.error) finish(kind, fields.status as MealStatus, answer.stored);
  };
  useSheetLock(isBusy);
  /** Nothing changes while the server has not answered, or it would look saved without being so. */
  const unlessBusy = <T,>(change: (value: T) => void) => (value: T) => {
    if (!isBusy) change(value);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    if (!based) onSent();
    void act("save", { meal: JSON.stringify(inputOf(plan, when, based ?? fresh)) });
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
                onMark={(status, { removeLeftovers }) =>
                  void act("mark", { id: meal.id, version: String(meal.version), status, removeLeftovers: removeLeftovers ? "yes" : "" })
                }
              />
              {meal.status === "skipped" && <p className="text-sm text-muted">{t.plan.settled.skipped}</p>}
              {staysCooked && meal.usedStock && <p className="text-sm text-muted">{t.plan.settled.cooked}</p>}
            </div>
          )}
          {isWhenOpen && (
            <div className="grid gap-3">
              <DayField
                date={when.date}
                today={today}
                isPossible={(date) => isPlannable(date, today)}
                onChange={unlessBusy((date) => onWhen({ ...when, date }))}
              />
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
          <PlanFields
            plan={plan}
            figures={shownFigures(plan, meal, { isAsEaten: staysCooked && !isOtherPlan })}
            people={people}
            isPast={isPast}
            isLocked={isWithoutServings}
            onChange={unlessBusy(onPlan)}
          />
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
                  void act("remove", { id: meal.id, version: String(meal.version), withLeftovers: withLeftovers ? "yes" : "" })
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
        {/* Here, where it is in view while somebody changes something further up. */}
        <p aria-live="polite" className="text-sm empty:absolute">
          {!(state.error && state.stored !== undefined) && effectOf({ meal, plan, isOtherPlan, isPlannedAgain }, i18n)}
        </p>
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

/**
 * What was typed must not be lost because there is no connection. An answer that comes too late is not waited
 * for, and "leaving" is somebody who is on the way to the login.
 */
async function answered(sent: Promise<MealState>): Promise<MealState | "late" | "leaving"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => (timer = setTimeout(resolve, PATIENCE_MS, "late")));
  try {
    return await Promise.race([sent, late]);
  } catch (error) {
    try {
      unstable_rethrow(error);
    } catch {
      return "leaving";
    }
    return { error: "unavailable" };
  } finally {
    clearTimeout(timer);
  }
}

/** What saving does besides what can be seen. */
function effectOf(
  { meal, plan, isOtherPlan, isPlannedAgain }: { meal: Meal | null; plan: Plan; isOtherPlan: boolean; isPlannedAgain: boolean },
  { t }: I18n,
): string {
  const { correction } = t;
  if (!meal || meal.status === "planned") return "";
  if (meal.status === "skipped") return correction.countsAgain;
  const givesBack = meal.usedStock && correction.givesBack;
  if (isPlannedAgain) return [correction.plannedAgain, givesBack].filter(Boolean).join(" ");
  if (!isOtherPlan) return "";
  // Nobody knows what is behind a note.
  if (plan.type === "note") return givesBack || "";
  return plan.type === "food" ? correction.recalculatedFood : correction.recalculated;
}

function doneText(status: MealStatus, { type }: Meal, { t }: I18n): string {
  return status === "cooked" && type !== "recipe" ? t.plan.done.eaten : t.plan.done[status];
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
