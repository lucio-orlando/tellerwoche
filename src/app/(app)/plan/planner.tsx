"use client";

import { createContext, type ReactNode, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import type { Slot } from "@/domain/meal";
import { MealSheet } from "./meal-sheet";
import type { Meal, WeekData } from "./week-data";

/** What the sheet is opened for. */
export type Target = { date: string; slot: Slot } | { meal: Meal };

type Planner = { open: (target: Target) => void };

const PlannerContext = createContext<Planner | null>(null);

/** Opens the sheet in which meals are planned, from anywhere in the week. */
export function usePlanner(): Planner {
  const planner = useContext(PlannerContext);
  if (!planner) throw new Error("usePlanner needs a PlannerProvider above it");
  return planner;
}

export function PlannerProvider({ week, children }: { week: WeekData; children: ReactNode }) {
  const [target, setTarget] = useState<Target | null>(null);
  const [done, setDone] = useState("");
  const keepFocusOn = useFocusAfterChange(week, target !== null);
  const finish = (message: string, date: string) => {
    keepFocusOn(date);
    setTarget(null);
    setDone(message);
  };
  const open = (next: Target) => {
    setDone("");
    setTarget(next);
  };
  return (
    <PlannerContext value={{ open }}>
      {children}
      <MealSheet week={week} target={target} onClose={() => setTarget(null)} onDone={finish} />
      {/* Always there, so that screen readers notice what appears in it. Above the navigation of a phone. */}
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-20 grid justify-items-center px-4 mb-[env(safe-area-inset-bottom)] wide:bottom-6">
        {done && <DoneNote key={done} text={done} onEnd={() => setDone("")} />}
      </div>
    </PlannerContext>
  );
}

/** The button that adds a meal to a day. */
export const addButtonId = (date: string) => `add-${date}`;

/**
 * A meal that was deleted or moved takes the focus with it. Then the day gets it, so that nobody starts at
 * the top of the page again.
 */
function useFocusAfterChange(week: WeekData, isOpen: boolean): (date: string) => void {
  const change = useRef<{ date: string; before: WeekData }>(null);
  useEffect(() => {
    if (isOpen || !change.current) return;
    // After the sheet has given the focus back to whatever opened it.
    const timer = setTimeout(() => {
      const { date, before } = change.current!;
      if (document.activeElement === document.body) document.getElementById(addButtonId(date))?.focus();
      if (week !== before) change.current = null;
    });
    return () => clearTimeout(timer);
  }, [week, isOpen]);
  return (date) => {
    change.current = { date, before: week };
  };
}

const NOTE_MS = 5000;

/** Goes away by itself: whatever it says can be seen in the week as well. */
function DoneNote({ text, onEnd }: { text: string; onEnd: () => void }) {
  const end = useEffectEvent(onEnd);
  useEffect(() => {
    const timer = setTimeout(end, NOTE_MS);
    return () => clearTimeout(timer);
  }, []);
  return <p className="animate-rise rounded-control bg-ink px-4 py-3 font-medium text-ground">{text}</p>;
}
