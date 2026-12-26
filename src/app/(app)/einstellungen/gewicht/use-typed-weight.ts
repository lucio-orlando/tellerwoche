import { useState } from "react";
import { readWeight } from "@/domain/weight";
import { useFocusOnAnswer } from "@/forms/action-form";
import type { FormState } from "@/forms/form-state";
import type { Change, SendChange } from "./use-weight-change";

/** What the two forms for a weight have in common: they read it, send it, and keep it if that fails. */
export function useTypedWeight(initial: string, send: SendChange, onDone: (change: Change) => void) {
  const [typed, setTyped] = useState(initial);
  const [state, setState] = useState<FormState>({});
  const [isBusy, setIsBusy] = useState(false);
  const body = useFocusOnAnswer<HTMLFormElement>(state);
  const change = async (wanted: Parameters<SendChange>[0]) => {
    if (isBusy) return;
    setIsBusy(true);
    setState({});
    const answer = await send(wanted);
    if (answer === "leaving") return;
    setIsBusy(false);
    if ("error" in answer) return setState(answer);
    onDone(answer);
  };
  return {
    typed,
    type: (next: string) => {
      if (isBusy) return;
      setTyped(next);
      setState({});
    },
    save: (day: string, isToday = false) => {
      const weight = readWeight(typed);
      if (weight === null) setState({ error: "invalidOwnWeight" });
      else void change({ day, weight, isToday });
    },
    remove: (day: string) => void change({ day, weight: null }),
    isBusy,
    /** What was typed is no weight. */
    isWrong: state.error === "invalidOwnWeight",
    /** Anything else that went wrong. */
    failure: state.error === "invalidOwnWeight" ? undefined : state.error,
    body,
  };
}
