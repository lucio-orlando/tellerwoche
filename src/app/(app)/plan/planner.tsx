"use client";

import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { mondayOf } from "@/domain/dates";
import type { Slot } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import type { RecipeToPlan } from "@/server/meal-choices";
import { DoneNote } from "@/ui/done-note";
import { MealSheet } from "./meal-sheet";
import { TakeOverSheet } from "./take-over-sheet";
import { TakenNote } from "./taken-note";
import { addButtonOf } from "./in-view";
import { useOpenDay } from "./open-day";
import { useLatestWeek } from "./use-latest-week";
import type { Meal, WeekData } from "./week-data";

/** What the sheet is opened for. */
export type Target = { date: string; slot: Slot } | RecipeToPlan | { meal: Meal };
/** What has changed. `date` is the day where the meal is now, or null if it is gone. */
export type Done = { message: string; date: string | null };

/** What was taken over from an earlier week into this one, and can be undone. */
type Taken = { mealIds: string[]; monday: string };

type Planner = { week: WeekData; open: (target: Target) => void; takeOver: () => void };

const PlannerContext = createContext<Planner | null>(null);

/** The week as it is now, and what opens the sheets in which meals are planned, from anywhere in it. */
export function usePlanner(): Planner {
  const planner = useContext(PlannerContext);
  if (!planner) throw new Error("usePlanner needs a PlannerProvider above it");
  return planner;
}

type PlannerProviderProps = {
  /** What the page has read. */
  week: WeekData;
  /** What the address of the page asks to plan. */
  asked: RecipeToPlan | null;
  children: ReactNode;
};

/** Stays when another week comes into view, as it does at midnight after a Sunday. */
export function PlannerProvider({ week: read, asked, children }: PlannerProviderProps) {
  const [target, setTarget] = useState<Target | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [isTakingOver, setIsTakingOver] = useState(false);
  const [taken, setTaken] = useState<Taken | null>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const { t, locale } = useI18n();
  const isSheetOpen = target !== null || isTakingOver;
  const week = useLatestWeek(read, isSheetOpen);
  const keepFocusOn = useFocusAfterChange(week, isSheetOpen);
  const { open: openDay } = useOpenDay(week);
  const finish = (next: Done) => {
    const opened = target && ("meal" in target ? target.meal.date : target.date);
    keepFocusOn([next.date, opened].flatMap((date) => date ?? []));
    if (next.date) openDay(next.date);
    setTarget(null);
    setDone(next);
  };
  const open = (next: Target) => {
    setDone(null);
    setTarget(next);
  };
  useAskedRecipe(asked, week, (recipe) => {
    // Closing the sheet brings the week back to where it was, and the focus as well. An empty day has nothing to open until
    // the recipe is planned, and nobody has to do that.
    if (week.days.some(({ date, meals }) => date === recipe.date && meals.length > 0)) flushSync(() => openDay(recipe.date));
    const day = addButtonOf(recipe.date);
    day?.scrollIntoView({ block: "center" });
    day?.focus({ preventScroll: true });
    open(recipe);
  });
  const takeOver = () => {
    setDone(null);
    // Only what is taken over now gets the focus, and not what is there from before if somebody closes the sheet.
    undoButton.current = null;
    setIsTakingOver(true);
  };
  const finishTakingOver = (mealIds: string[]) => {
    setIsTakingOver(false);
    setTaken({ mealIds, monday: week.monday });
  };
  const finishUndoing = ({ removed, kept }: { removed: number; kept: number }) => {
    keepFocusOn(week.days.flatMap(({ date }) => (date < week.today ? [] : date)));
    setTaken(null);
    const message = [(removed > 0 || kept === 0) && t.takeOver.undone, kept > 0 && plural(t.takeOver.kept, kept, locale)].filter(Boolean).join(" ");
    setDone({ message, date: null });
  };
  // Somebody who has a look at another week finds it again when they come back.
  const isUndoable = taken?.monday === week.monday;
  const isElsewhere = done?.date && mondayOf(done.date) !== week.monday;
  return (
    <PlannerContext value={{ week, open, takeOver }}>
      {children}
      <MealSheet week={week} target={target} onClose={() => setTarget(null)} onDone={finish} />
      <TakeOverSheet week={week} open={isTakingOver} onClose={() => setIsTakingOver(false)} onDone={finishTakingOver} undoButton={undoButton} />
      <DoneNote
        text={done?.message}
        link={isElsewhere ? { href: `/?woche=${done.date}`, label: t.plan.showWeek } : undefined}
        onEnd={() => setDone(null)}
      >
        {isUndoable && (
          <TakenNote key={taken.mealIds[0]} mealIds={taken.mealIds} undoButton={undoButton} onUndone={finishUndoing} onClose={() => setTaken(null)} />
        )}
      </DoneNote>
    </PlannerContext>
  );
}

/**
 * Opens the sheet for a recipe that comes from its own page. Before that, the address goes back to the one of the week,
 * so that nobody plans it a second time by loading the page again or coming back to it. A real change of the page, as
 * Next would otherwise take the next answer for another page, and start it from the top.
 */
function useAskedRecipe(asked: RecipeToPlan | null, { monday, today }: WeekData, open: (recipe: RecipeToPlan) => void) {
  const router = useRouter();
  const waiting = useRef<RecipeToPlan>(null);
  const move = useEffectEvent(() => {
    if (asked) {
      waiting.current = asked;
      router.replace(monday === mondayOf(today) ? "/" : `/?woche=${monday}`, { scroll: false });
    } else if (waiting.current) {
      const recipe = waiting.current;
      waiting.current = null;
      open(recipe);
    }
  });
  useEffect(() => {
    // Once the address has changed, as the sheet adds its own entry after it.
    const timer = setTimeout(move);
    return () => clearTimeout(timer);
  }, [asked]);
}

/**
 * A meal that was deleted or moved takes the focus with it. Then the first of these days that is in view gets
 * it, so that nobody starts at the top of the page again.
 */
function useFocusAfterChange(week: WeekData, isOpen: boolean): (dates: string[]) => void {
  const change = useRef<{ dates: string[]; before: WeekData }>(null);
  useEffect(() => {
    if (isOpen || !change.current) return;
    // After the sheet has given the focus back to whatever opened it.
    const timer = setTimeout(() => {
      const { dates, before } = change.current!;
      const buttons = dates.flatMap((date) => addButtonOf(date) ?? []);
      if (document.activeElement === document.body) buttons[0]?.focus();
      if (week !== before) change.current = null;
    });
    return () => clearTimeout(timer);
  }, [week, isOpen]);
  return (dates) => {
    change.current = { dates, before: week };
  };
}
