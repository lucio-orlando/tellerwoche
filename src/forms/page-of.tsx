"use client";

import { createContext, type ReactNode, useContext } from "react";
import type { FormAction, FormState } from "./form-state";

const PersonContext = createContext<string | null>(null);

/**
 * A page that was made for this person. All its forms say so, and `answerForPage` refuses them once somebody else has
 * signed in. Each page says it for itself: the layout can still be that of the person before, as Next.js keeps it when
 * somebody goes on in the same tab.
 */
export function PageOf({ person, children }: { person: string; children: ReactNode }) {
  // If the page comes again for somebody else, it starts anew, without what the person before has typed.
  return (
    <PersonContext key={person} value={person}>
      {children}
    </PersonContext>
  );
}

/** Lets an action send the person of its page as `person`. */
export function useForPage<S extends FormState>(action: FormAction<S>): FormAction<S> {
  const person = useContext(PersonContext);
  if (person === null) return action;
  return (previous, form) => {
    form.set("person", person);
    return action(previous, form);
  };
}
