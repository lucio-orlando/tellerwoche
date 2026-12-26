"use client";

import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { mondayOf } from "@/domain/dates";
import type { Slot } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { DoneNote } from "@/ui/done-note";
import { MealSheet } from "./meal-sheet";
import type { Meal, WeekData } from "./week-data";

/** What the sheet is opened for. */
export type Target = { date: string; slot: Slot } | { meal: Meal };
/** What has changed. `date` is the day where the meal is now, or null if it is gone. */
export type Done = { message: string; date: string | null };

type Planner = { open: (target: Target) => void };

const PlannerContext = createContext<Planner | null>(null);

/** Opens the sheet in which meals are planned, from anywhere in the week. */
export function usePlanner(): Planner {
  const planner = useContext(PlannerContext);
  if (!planner) throw new Error("usePlanner needs a PlannerProvider above it");
  return planner;
}

/** Stays when another week comes into view, as it does at midnight after a Sunday. */
export function PlannerProvider({ week, children }: { week: WeekData; children: ReactNode }) {
  const { t } = useI18n();
  const [target, setTarget] = useState<Target | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const keepFocusOn = useFocusAfterChange(week, target !== null);
  const finish = (next: Done) => {
    const opened = target && ("meal" in target ? target.meal.date : target.date);
    keepFocusOn([next.date, opened].flatMap((date) => date ?? []));
    setTarget(null);
    setDone(next);
  };
  const open = (next: Target) => {
    setDone(null);
    setTarget(next);
  };
  const isElsewhere = done?.date && mondayOf(done.date) !== week.monday;
  return (
    <PlannerContext value={{ open }}>
      {children}
      <MealSheet week={week} target={target} onClose={() => setTarget(null)} onDone={finish} />
      <DoneNote
        text={done?.message}
        link={isElsewhere ? { href: `/?woche=${done.date}`, label: t.plan.showWeek } : undefined}
        onEnd={() => setDone(null)}
      />
    </PlannerContext>
  );
}

/** The button that adds a meal to a day. */
export const addButtonId = (date: string) => `add-${date}`;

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
      const buttons = dates.flatMap((date) => document.getElementById(addButtonId(date)) ?? []);
      if (document.activeElement === document.body) buttons[0]?.focus();
      if (week !== before) change.current = null;
    });
    return () => clearTimeout(timer);
  }, [week, isOpen]);
  return (dates) => {
    change.current = { dates, before: week };
  };
}
