import { useCallback, useEffect, useState } from "react";
import type { PantryDetails, PantryFood } from "@/server/pantry";

const PAUSE_MS = 150;

/** Gets JSON from the app itself. Whoever is signed out meanwhile gets to the login. */
async function load<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal });
  if (response.status === 401) location.assign("/login");
  if (!response.ok) throw new Error(String(response.status));
  return response.json() as Promise<T>;
}

/** `foods` is null if they could not be loaded. */
type Results = { search: string; foods: PantryFood[] | null };

/**
 * All foods that match, also those without any stock. While a new search runs, the last results stay, so that
 * the list does not flicker.
 */
export function useFoodSearch(search: string): { results: Results | undefined; retry: () => void } {
  const [results, setResults] = useState<Results>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (search === "") return;
    const request = new AbortController();
    const timer = setTimeout(() => {
      load<PantryFood[]>(`/vorrat/suche?${new URLSearchParams({ suche: search })}`, request.signal).then(
        (foods) => setResults({ search, foods }),
        () => request.signal.aborted || setResults({ search, foods: null }),
      );
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [search, attempt]);
  return { results: search === "" ? undefined : results, retry: () => setAttempt((count) => count + 1) };
}

/** A food with its last changes. `show` puts in what an action has answered. */
export function useDetails(foodId: string) {
  const [details, setDetails] = useState<PantryDetails>();
  const [isFailed, setIsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    load<PantryDetails>(`/vorrat/${foodId}`, request.signal).then(
      // An action that was faster knows more.
      (loaded) => setDetails((shown) => shown ?? loaded),
      () => request.signal.aborted || setIsFailed(true),
    );
    return () => request.abort();
  }, [foodId, attempt]);
  const retry = () => {
    setIsFailed(false);
    setAttempt((count) => count + 1);
  };
  const show = useCallback((next: PantryDetails) => setDetails(next), []);
  return { details, isFailed: isFailed && !details, retry, show };
}
