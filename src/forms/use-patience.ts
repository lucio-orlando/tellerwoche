"use client";

import { useRef, useState } from "react";
import { PATIENCE_MS } from "@/client/patiently";
import type { FormAction, FormState } from "./form-state";
import { useFreeRouter } from "./use-free-router";

/**
 * Notices when the answer of an action takes too long. It still counts whenever it comes, until `giveUp` makes room
 * for another try. The request itself goes on even then, as it may be on its way through a weak connection.
 */
export function usePatience<S extends FormState>(action: FormAction<S>) {
  const freeRouter = useFreeRouter();
  const [isLate, setIsLate] = useState(false);
  const stopWaiting = useRef<() => void>(null);

  const patient: FormAction<S> = async (previous, form) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const givenUp = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        stopWaiting.current = () => reject(new Error("Sent again"));
        setIsLate(true);
      }, PATIENCE_MS);
    });
    try {
      return await Promise.race([action(previous, form), givenUp]);
    } finally {
      clearTimeout(timer);
      stopWaiting.current = null;
      setIsLate(false);
    }
  };
  const giveUp = () => {
    if (!stopWaiting.current) return;
    stopWaiting.current();
    freeRouter();
  };
  return { patient, isLate, giveUp };
}
