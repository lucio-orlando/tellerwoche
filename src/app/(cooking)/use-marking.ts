import { type RefObject, useEffect, useId, useState } from "react";
import { useFocusOnAnswer } from "@/forms/action-form";
import { useTimedAction } from "@/forms/use-timed-action";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { type CookedState, markCookedAction } from "./actions";
import type { MealToCook } from "./load-dish";

export type Marking = {
  /** What the plan says about the meal now. */
  outcome: "planned" | "cooked" | "gone";
  success?: string;
  error?: string;
  /** Why it may be a mistake to mark it, such as another day. Empty if nothing speaks against it. */
  doubt: string;
  /** Of the element that says so. */
  doubtId: string;
  isBusy: boolean;
  mark: () => Promise<void>;
  /** Drops an error that is about the last try. */
  forget: () => void;
  /** Goes to what holds the messages, as every new one takes the focus. */
  messages: RefObject<HTMLDivElement | null>;
};

type Answer = CookedState & { version?: number };

/** Lets somebody tell the plan that the meal is cooked. The answer lasts as long as the page, whichever step is open. */
export function useMarking(meal: MealToCook | undefined, isMissing: boolean): Marking {
  const { t } = useI18n();
  const [state, setState] = useState<Answer>({});
  const [isBusy, setIsBusy] = useState(false);
  const doubtId = useId();
  const timed = useTimedAction();
  const messages = useFocusOnAnswer<HTMLDivElement>(state);
  const { success, error } = state;
  // As soon as there is a newer version, that one counts, as somebody may have taken it back.
  const isCooked = meal?.status === "cooked" || (success !== undefined && state.version === meal?.version);
  const outcome = isCooked ? "cooked" : isMissing || error === "mealGone" ? "gone" : "planned";
  useEffect(() => {
    if (outcome !== "planned") return;
    // Runs once it is another one. If somebody else has seen to that, the button goes and takes the focus along.
    return () => {
      if (document.activeElement === document.body) messages.current?.querySelector<HTMLElement>("[role]")?.focus();
    };
  }, [outcome, messages]);
  const usedStock = meal?.usedStock || state.usedStock;
  const done = usedStock ? fill(t.plan.done.usedStock, { done: t.cooking.isCooked }) : t.cooking.isCooked;
  const doubts = [meal?.status === "skipped" && t.cooking.skipped, meal?.otherDay && fill(t.cooking.otherDay, { day: meal.otherDay })];
  const problem = outcome === "gone" ? t.cooking.gone : error === "mealChanged" ? t.cooking.changed : error && t.errors[error];
  return {
    outcome, doubtId, isBusy, messages,
    success: isCooked ? done : undefined,
    error: isCooked ? undefined : problem,
    doubt: outcome === "planned" ? doubts.filter(Boolean).join(" ") : "",
    mark: async () => {
      if (!meal || isBusy) return;
      const { id, version } = meal;
      setIsBusy(true);
      const next: CookedState | "leaving" = await timed(markCookedAction, { id, version: String(version) });
      if (next === "leaving") return;
      setIsBusy(false);
      setState({ ...next, version });
    },
    forget: () => setState((last) => (last.error && last.error !== "mealGone" ? {} : last)),
  };
}
