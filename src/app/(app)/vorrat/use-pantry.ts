import { useCallback, useEffect, useState } from "react";
import { PATIENCE_MS } from "@/forms/use-timed-action";
import type { PantryDetails, PantryFood } from "@/server/pantry";
import { useStock } from "./stock-provider";

const PAUSE_MS = 150;

/**
 * Gets JSON from the app itself, or null if that fails or takes too long. Whoever is signed out meanwhile gets
 * to the login. After `stop`, nothing comes any more.
 */
function load<T>(path: string, onEnd: (answer: T | null) => void): { stop: () => void } {
  const request = new AbortController();
  let isStopped = false;
  const timer = setTimeout(() => request.abort(), PATIENCE_MS);
  const get = async (): Promise<T | null> => {
    const response = await fetch(path, { signal: request.signal });
    if (response.status === 401) location.assign("/login");
    return response.ok ? ((await response.json()) as T) : null;
  };
  void get()
    .catch(() => null)
    .then((answer) => {
      clearTimeout(timer);
      if (!isStopped) onEnd(answer);
    });
  return {
    stop: () => {
      isStopped = true;
      request.abort();
    },
  };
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
    let request: { stop: () => void } | undefined;
    const timer = setTimeout(() => {
      const path = `/vorrat/suche?${new URLSearchParams({ suche: search })}`;
      request = load<PantryFood[]>(path, (foods) => setResults({ search, foods }));
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      request?.stop();
    };
  }, [search, attempt]);
  const retry = () => {
    setResults(undefined);
    setAttempt((count) => count + 1);
  };
  return { results: search === "" ? undefined : results, retry };
}

/** A food with its last changes, as of the last answer about it. `show` puts in what an action has answered. */
export function useDetails(foodId: string) {
  const { answers } = useStock();
  // An answer from before the sheet was opened can be old.
  const [before] = useState(() => answers.get(foodId));
  const answered = answers.get(foodId);
  const [loaded, setLoaded] = useState<PantryDetails>();
  const [isFailed, setIsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const show = useCallback((next: PantryDetails) => setLoaded((shown) => laterOf(shown, next)), []);
  useEffect(() => {
    const request = load<PantryDetails>(`/vorrat/${foodId}`, (details) => (details ? show(details) : setIsFailed(true)));
    return request.stop;
  }, [foodId, attempt, show]);
  const retry = () => {
    setIsFailed(false);
    setAttempt((count) => count + 1);
  };
  const details = answered && answered !== before ? laterOf(loaded, answered) : loaded;
  return { details, isFailed: isFailed && !details, retry, show };
}

const laterOf = (shown: PantryDetails | undefined, next: PantryDetails): PantryDetails =>
  shown && shown.readAt > next.readAt ? shown : next;
