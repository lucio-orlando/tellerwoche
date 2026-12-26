"use client";

import { useRef } from "react";
import { newId } from "@/client/new-id";
import type { FormAction, FormState } from "./form-state";

/**
 * For a form that adds something: sends an ID along, as `newId`, under which the server stores it. If an answer
 * is lost, nobody knows whether it was stored. Trying again then sends the same ID, and nothing is added twice.
 *
 * `about` is the field that says what is added. With another text there, such as another link, it is something else,
 * and after a success, the same once more is meant. Both get an ID of their own.
 */
export function useNewId<S extends FormState>(action: FormAction<S>, about: string): FormAction<S> {
  const sent = useRef<{ text: unknown; id: string }>(null);
  return async (previous, form) => {
    const text = form.get(about);
    const mine = { text, id: sent.current?.text === text ? sent.current.id : newId() };
    sent.current = mine;
    form.set("newId", mine.id);
    const state = await action(previous, form);
    // Not if it was sent again meanwhile: that one still needs its ID, should its own answer get lost.
    if (!state.error && sent.current === mine) sent.current = null;
    return state;
  };
}
