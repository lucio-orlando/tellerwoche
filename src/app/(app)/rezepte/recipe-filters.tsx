"use client";

import { useRouter } from "next/navigation";
import { createContext, type ReactNode, type RefObject, useContext, useEffect, useRef } from "react";
import { addressOf, type Wanted } from "./address";

const PAUSE_MS = 250;

type Filters = {
  /** What the list shows. */
  shown: Wanted;
  field: RefObject<HTMLInputElement | null>;
  /** Searches after a short pause. */
  look: (typed: string) => void;
  /** Filters at once. */
  choose: (change: Partial<Wanted>) => void;
};

const FiltersContext = createContext<Filters | null>(null);

export function useFilters(): Filters {
  const filters = useContext(FiltersContext);
  if (!filters) throw new Error("useFilters needs RecipeFilters above it");
  return filters;
}

/**
 * For everything that decides which recipes are listed. Until the next list is there, the address is still the old one, so
 * what somebody wants is kept here: neither the text nor a filter gets lost if both change on a slow connection.
 */
export function RecipeFilters({ search, isAtHome, category, children }: Wanted & { children: ReactNode }) {
  const router = useRouter();
  const wanted = useRef<Wanted>({ search, isAtHome, category });
  const field = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    // Whoever is typing is ahead of the page.
    if (timer.current !== undefined) return;
    // After going back, the list is for another text. Otherwise what was typed stays, with the space at its end.
    if (search !== wanted.current.search && field.current) field.current.value = search;
    wanted.current = { search, isAtHome, category };
  }, [search, isAtHome, category]);

  const look = (typed: string) => {
    clearTimeout(timer.current);
    wanted.current.search = typed.trim();
    timer.current = setTimeout(() => {
      timer.current = undefined;
      router.replace(addressOf(wanted.current), { scroll: false });
    }, PAUSE_MS);
  };
  const choose = (change: Partial<Wanted>) => {
    clearTimeout(timer.current);
    timer.current = undefined;
    Object.assign(wanted.current, change);
    router.push(addressOf(wanted.current), { scroll: false });
  };
  return <FiltersContext value={{ shown: { search, isAtHome, category }, field, look, choose }}>{children}</FiltersContext>;
}
