"use client";

import { Ban, BookOpen, Check, CircleAlert, CookingPot } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { isPlannable, type MealStatus } from "@/domain/meal";
import { leftoverAvailable } from "@/domain/portions";
import { useFocusOnAnswer } from "@/forms/action-form";
import { LoginBeside } from "@/forms/login-beside";
import { useTimedAction } from "@/forms/use-timed-action";
import { type I18n, useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { Button, buttonClass } from "@/ui/button";
import { DayField } from "@/ui/day-field";
import { DishPlate } from "@/ui/dish-plate";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { SheetBody, SheetFooter, SheetHeader, useSheetLock } from "@/ui/sheet";
import { deleteMealAction, markMealAction, type MealState, saveMealAction } from "./actions";
import { factsOf, inputOf, isSamePlan, type Plan, planOf, presentPlan, type SaveTarget, shownFigures, type When } from "./draft";
import { LeaveLink, StatusField } from "./meal-actions";
import { MealMenu } from "./meal-menu";
import { PlanFields, TextButton } from "./plan-fields";
import type { Done } from "./planner";
import { SlotField } from "./slot-field";
import { eatersText, occasionsText, portions, statusText, whenText } from "./texts";
import { dayName, type Meal, type MealOf, type Person, type WeekData } from "./week-data";

type EditStepProps = {
  week: WeekData;
  /** As it was when the sheet opened. Null for a new one. */
  meal: Meal | null;
  /** The ID under which it is saved as a new one, and whether that was tried before. */
  fresh: Extract<SaveTarget, { newId: string }>;
  plan: Plan;
  when: When;
  /** Nobody has chosen the day yet. */
  isWhenGuessed: boolean;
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

/** When it is, who eats and how much. */
export function EditStep({
  week, meal, fresh, plan: chosen, when, isWhenGuessed, onPlan, onWhen, onSent, onMarked, onLoad, onChooseAgain, onPlanRest, onDone,
}: EditStepProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { monday, today } = week;
  // What the next save replaces. Somebody else may have changed or deleted the meal since it was opened.
  const [based, setBased] = useState(meal && { id: meal.id, version: meal.version });
  const [isWhenOpen, setIsWhenOpen] = useState(isWhenGuessed);
  const whenFields = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const toggleWhen = () => {
    flushSync(() => setIsWhenOpen(!isWhenOpen));
    // Of a stored meal, the menu has opened them, and the button that closes them is only there together with them.
    if (meal) (isWhenOpen ? actions : whenFields).current?.querySelector<HTMLElement>("[aria-expanded]")?.focus({ preventScroll: true });
    // They can lie out of view for whoever has scrolled.
    whenFields.current?.scrollIntoView({ block: "nearest" });
  };
  const whenButton = (
    <TextButton isExpanded={isWhenOpen} onClick={toggleWhen}>
      {t.plan.changeWhen}
    </TextButton>
  );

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
  const conflict = useFocusOnAnswer<HTMLDivElement>(state);
  // The focus alone may leave the beginning of a long message out of view. `nearest` moves nothing that is in view,
  // and the frame of the sheet stays where it is. Not returned: some browsers answer with a promise.
  useEffect(() => {
    void conflict.current?.querySelector("svg")?.scrollIntoView({ block: "nearest" });
  }, [state, conflict]);
  const isBusy = doing !== null;
  // What is stored can be something else than what the sheet was opened with, also if nothing looks changed here.
  const [isUncertain, setIsUncertain] = useState(false);
  const finish = (act: Act, status: MealStatus, { stored, stock }: MealState) => {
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
    onDone({ message: stock ? fill(t.plan.done[stock === "used" ? "usedStock" : "gaveBack"], { done }) : done, date: meal!.date });
  };
  const timed = useTimedAction();
  const act = async (kind: Act, fields: Record<string, string>) => {
    if (isBusy) return;
    setDoing(kind);
    const answer: MealState | "leaving" = await timed(ACTIONS[kind], fields);
    if (answer === "leaving") return;
    setDoing(null);
    setState(answer);
    // After a conflict, the next save replaces what is there now. A meal that is gone is planned again.
    if (answer.stored === null) setBased(null);
    else if (kind === "save" && answer.stored) setBased({ id: answer.stored.id, version: answer.stored.version });
    if (!answer.error) setIsUncertain(false);
    else if (answer.stored !== undefined || (kind === "save" && answer.error === "unconfirmed")) setIsUncertain(true);
    if (!answer.error) finish(kind, fields.status as MealStatus, answer);
  };
  useSheetLock(isBusy);
  /** Nothing changes while the server has not answered, or it would look saved without being so. */
  const unlessBusy = <T,>(change: (value: T) => void) => (value: T) => {
    if (!isBusy) change(value);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Without a button to save, Enter in a field would still send the form.
    if (isBusy || !canSave) return;
    if (!based) onSent();
    void act("save", { meal: JSON.stringify(inputOf(plan, when, based ?? fresh)) });
  };

  // The days of the week in view that have something else at that time already.
  const isTaken = ({ id, slot, status }: Meal) => slot === when.slot && status !== "skipped" && id !== meal?.id;
  const taken = week.days.filter(({ meals }) => meals.some(isTaken)).map(({ date }) => date);
  const isWithoutServings = plan.type === "recipe" && plan.recipe.servings === null;
  const leftovers = leftoversOf(week.days.flatMap(({ meals }) => meals).find(({ id }) => id === meal?.id) ?? meal);
  const isOtherRecipe = meal?.type === "recipe" && plan.type === "recipe" && plan.recipe.id !== meal.recipeId;
  const recipeId = plan.type === "recipe" ? plan.recipe.id : plan.type === "leftover" ? plan.source.recipeId : undefined;
  const imageId = imageOf(plan);
  const isPastMeal = meal !== null && meal.date < today;
  const marking = (stored: Meal) => ({
    meal: stored,
    leftovers,
    monday,
    onMark: (status: MealStatus, { removeLeftovers }: { removeLeftovers: boolean }) =>
      void act("mark", { id: stored.id, version: String(stored.version), status, removeLeftovers: removeLeftovers ? "yes" : "" }),
  });
  const canCook = meal?.type === "recipe" && meal.status === "planned" && meal.date >= today;
  const canSave = isUnsaved || isUncertain;
  const canPlanRest = meal?.type === "recipe" && meal.status !== "skipped" && !canSave && hasRest(meal);

  return (
    <form onSubmit={submit} className="contents" noValidate>
      <SheetHeader
        title={titleOf(plan, i18n)}
        lang={titleLangOf(plan)}
        above={
          <>
            {whenText(when, i18n, monday)}
            {plan.type === "leftover" && ` · ${fill(t.week.leftoverOf, { day: dayName(plan.source.date, i18n) })}`}
          </>
        }
        day={{ date: when.date, today }}
        // Only a dish that can be seen is worth the room.
        picture={imageId && <DishPlate imageId={imageId} title={titleOf(plan, i18n)} className="size-full" />}
      >
        {!meal && <div className="-my-2">{whenButton}</div>}
      </SheetHeader>
      <SheetBody>
        <div aria-busy={isBusy} className="-mt-1 grid gap-3.5 aria-busy:pointer-events-none">
          {/* Not in the footer, where it would leave no room for the meal on a small phone. */}
          {state.error && state.stored && !isBusy && (
            <div ref={conflict} className="grid gap-2 [&_svg]:scroll-mt-7">
              <FormMessage tone="error">{t.errors[state.error]}</FormMessage>
              <p className="text-sm">{fill(t.plan.storedNow, { what: summaryOf(state.stored, week, i18n) })}</p>
              <Button variant="secondary" onClick={() => onLoad(state.stored!)}>
                {t.plan.loadStored}
              </Button>
            </div>
          )}
          {meal && isPastMeal && <StatusField {...marking(meal)} isPending={isBusy} />}
          {meal && (
            <div ref={actions} className="flex flex-wrap items-center gap-2 @max-[17rem]:gap-1.5 [&>a]:@max-[17rem]:px-3">
              {canCook && (
                <LeaveLink
                  href={`/plan/${meal.id}/kochen`}
                  isUnsaved={isUnsaved}
                  confirm={t.cooking.leavePlan}
                  // There is one main button: as soon as something has changed, it is the one that saves.
                  className={buttonClass(canSave ? "secondary" : "primary")}
                >
                  <CookingPot className="size-6 shrink-0 @max-[17rem]:hidden" aria-hidden="true" />
                  {t.cooking.title}
                </LeaveLink>
              )}
              {recipeId && (
                <LeaveLink href={`/rezepte/${recipeId}`} label={t.plan.viewRecipe} isUnsaved={isUnsaved} confirm={t.plan.leave} className={buttonClass("secondary")}>
                  <BookOpen className="size-5.5 shrink-0 @max-[21rem]:hidden" aria-hidden="true" />
                  {t.plan.recipe}
                </LeaveLink>
              )}
              <div className="ml-auto">
                <MealMenu
                  {...marking(meal)}
                  isPast={isPastMeal}
                  isPending={isBusy}
                  onChangeWhen={() => !isWhenOpen && toggleWhen()}
                  onChooseAgain={meal.type === "leftover" ? undefined : () => !isBusy && onChooseAgain()}
                  onRemove={({ withLeftovers }) =>
                    void act("remove", { id: meal.id, version: String(meal.version), withLeftovers: withLeftovers ? "yes" : "" })
                  }
                />
              </div>
            </div>
          )}
          {isWhenOpen && (
            <div ref={whenFields} className="grid scroll-mt-4 animate-calm gap-3">
              {meal && <div className="-mb-2">{whenButton}</div>}
              <DayField
                date={when.date}
                today={today}
                isPossible={(date) => isPlannable(date, today)}
                planned={taken}
                onChange={unlessBusy((date) => onWhen({ ...when, date }))}
              />
              <SlotField when={when} onChange={unlessBusy(onWhen)} />
            </div>
          )}
          {/* Below the days, as another day can make it longer. */}
          {meal && <Settled meal={meal} plan={plan} isPast={isPastMeal} isPlannedAgain={isPlannedAgain} />}
          {isWithoutServings && (
            <div>
              <Warning>{t.plan.servingsGone}</Warning>
              <LeaveLink href={`/rezepte/${plan.recipe.id}/pruefen`} isUnsaved={isUnsaved} confirm={t.plan.leave}>
                {t.plan.enterServings}
              </LeaveLink>
            </div>
          )}
          {isOtherRecipe && leftovers.length > 0 && (
            <Warning>{fill(t.plan.leftoversFollow, { when: occasionsText(leftovers, i18n, monday) })}</Warning>
          )}
          <PlanFields
            plan={plan}
            day={{ date: when.date, today }}
            figures={shownFigures(plan, meal, { isAsEaten: staysCooked && !isOtherPlan })}
            people={people}
            isPast={isPast}
            isLocked={isWithoutServings}
            onChange={unlessBusy(onPlan)}
          />
          {/* A stored meal has them further up. */}
          {!meal && (
            <div className="flex flex-wrap items-center gap-x-6 border-t border-line pt-2">
              <TextButton onClick={() => !isBusy && onChooseAgain()}>{t.plan.chooseAgain}</TextButton>
              {recipeId && (
                <LeaveLink href={`/rezepte/${recipeId}`} isUnsaved={isUnsaved} confirm={t.plan.leave}>
                  {t.plan.viewRecipe}
                </LeaveLink>
              )}
            </div>
          )}
        </div>
        {/* A screen reader leaves out what is within something busy. Saving says it on its button. */}
        <p role="status" className="sr-only">
          {doing === "mark" && t.plan.pending}
          {doing === "remove" && t.plan.deleting}
        </p>
      </SheetBody>
      <SheetFooter isEmpty={!canSave && !canPlanRest}>
        {state.error && !state.stored && !isBusy && <FormMessage tone="error">{t.errors[state.error]}</FormMessage>}
        {state.error === "signedOut" && !isBusy && <LoginBeside />}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
          {canPlanRest && (
            <Button variant="secondary" onClick={() => !isBusy && onPlanRest(meal)}>
              {t.plan.planLeftover}
            </Button>
          )}
          {canSave && (
            <PendingButton type="submit" pending={isBusy}>
              {isBusy && doing === "save" ? t.plan.pending : meal ? t.actions.save : t.plan.submit}
            </PendingButton>
          )}
        </div>
      </SheetFooter>
    </form>
  );
}

type SettledProps = { meal: Meal; plan: Plan; isPast: boolean; isPlannedAgain: boolean };

/**
 * What has become of the meal, what that means, and what saving does about it: from the start, so that nothing grows
 * with the first change. In the past, the buttons above say the first part.
 */
function Settled({ meal, plan, isPast, isPlannedAgain }: SettledProps) {
  const i18n = useI18n();
  const { settled } = i18n.t.plan;
  const isSkipped = meal.status === "skipped";
  const status = !isPast && meal.status !== "planned" && statusText(meal.status, meal, i18n);
  const meaning = isSkipped ? settled.skipped : meal.usedStock && !isPlannedAgain && settled.cooked;
  const text = [meaning, effectOf({ meal, plan, isPlannedAgain }, i18n)].filter(Boolean).join(" ");
  const Icon = isSkipped ? Ban : Check;
  return (
    <p role="status" className="flex gap-2 text-sm empty:absolute">
      {status && <Icon className="size-5 shrink-0" strokeWidth={2.5} aria-hidden="true" />}
      {(status || text) && (
        <span className="min-w-0 text-muted">
          {status && <b className="font-semibold text-ink">{status}.</b>} {text}
        </span>
      )}
    </p>
  );
}

/** Worth knowing before something is changed. */
function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2">
      <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** What saving does besides what can be seen. */
function effectOf({ meal, plan, isPlannedAgain }: Pick<SettledProps, "meal" | "plan" | "isPlannedAgain">, { t }: I18n): string {
  const { correction } = t;
  if (meal.status === "planned") return "";
  if (meal.status === "skipped") return correction.countsAgain;
  const givesBack = meal.usedStock && correction.givesBack;
  if (isPlannedAgain) return [correction.plannedAgain, givesBack].filter(Boolean).join(" ");
  if (meal.type === "leftover" && meal.source.isPotKnown) return "";
  // Without its servings, it can only be moved, and that keeps what was reckoned.
  if (plan.type === "recipe" && plan.recipe.servings === null) return "";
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

function titleLangOf(plan: Plan) {
  if (plan.type === "leftover") return plan.source.titleLang;
  return plan.type === "recipe" ? plan.recipe.titleLang : undefined;
}

function imageOf(plan: Plan): string | null {
  if (plan.type === "recipe") return plan.recipe.imageId;
  return plan.type === "leftover" ? plan.source.imageId : null;
}

const leftoversOf = (meal: Meal | null): When[] => (meal?.type === "recipe" ? meal.leftovers : []);
const hasRest = ({ leftoverShare, leftoverTaken }: MealOf<"recipe">) => leftoverAvailable(leftoverShare, [leftoverTaken]) > 0;

/** What somebody else has made of the meal, in a few words. */
function summaryOf(meal: Meal, { people, monday }: { people: Person[]; monday: string }, i18n: I18n): string {
  const cooked = meal.type === "recipe" && portions(i18n.t.recipes.servings, meal.servingsToCook, i18n);
  return [meal.title, whenText(meal, i18n, monday), eatersText(meal, people, i18n), cooked].filter(Boolean).join(" · ");
}
