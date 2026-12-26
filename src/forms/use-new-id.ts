"use client";

import { useRef } from "react";
import { newId } from "@/client/new-id";
import type { FormAction, FormState } from "./form-state";

/**
 * For a form that adds something: sends an ID along, as `newId`, under which the server stores it. If an answer
 * is lost, nobody knows whether it was stored. Trying again then sends the same ID, and nothing is added twice.
 *
 * Whatever was changed since gets an ID of its own, or the change would be lost without a word: two of something can
 * be seen, and one removed. After a success, the same once more is meant, also with its own.
 */
export function useNewId<S extends FormState>(action: FormAction<S>): FormAction<S> {
  const sent = useRef<{ typed: string; id: string }>(null);
  return async (previous, form) => {
    const typed = typedIn(form);
    const mine = { typed, id: sent.current?.typed === typed ? sent.current.id : newId() };
    sent.current = mine;
    form.set("newId", mine.id);
    const state = await action(previous, form);
    // Not if it was sent again meanwhile: that one still needs its ID, should its own answer get lost.
    if (!state.error && sent.current === mine) sent.current = null;
    return state;
  };
}

/** Everything in the form but what is added to it on the way, see also `useForPage`. */
const typedIn = (form: FormData) => JSON.stringify([...form].filter(([name]) => name !== "person" && name !== "newId"));
