"use client";

import { createContext, type ReactNode, useContext, useEffect, useEffectEvent, useState } from "react";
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
  const finish = (message: string) => {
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
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-20 grid justify-items-center px-4 mb-[env(safe-area-inset-bottom)] wide:bottom-6">
        {done && <DoneNote key={done} text={done} onEnd={() => setDone("")} />}
      </div>
    </PlannerContext>
  );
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
