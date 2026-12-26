import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PATIENCE_MS } from "@/forms/use-timed-action";
import { PERSON_HEADER } from "@/person-header";
import type { PantryFood } from "@/server/pantry";
import { useStock } from "./stock-provider";
import type { StockAnswer } from "./stock-store";

const PAUSE_MS = 150;

type Load = <T>(path: string, onEnd: (answer: T | null) => void) => { stop: () => void };

/**
 * Gets JSON from the app itself, or null if that fails or takes too long. Whoever is signed out meanwhile gets
 * to the login, and whoever else is signed in by now gets a page of their own. After `stop`, nothing comes any more.
 */
function useLoad(): Load {
  const router = useRouter();
  const { personId } = useStock();
  return useCallback<Load>(
    <T>(path: string, onEnd: (answer: T | null) => void) => {
      const request = new AbortController();
      let isStopped = false;
      const timer = setTimeout(() => request.abort(), PATIENCE_MS);
      const get = async (): Promise<T | null> => {
        const response = await fetch(path, { headers: { [PERSON_HEADER]: personId }, signal: request.signal });
        if (response.status === 401) location.assign("/login");
        if (response.status === 409) router.refresh();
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
    },
    [router, personId],
  );
}

/** `foods` is null if they could not be loaded. */
type Results = { search: string; foods: PantryFood[] | null };

/**
 * All foods that match, also those without any stock. While a new search runs, the last results stay, so that
 * the list does not flicker.
 */
export function useFoodSearch(search: string): { results: Results | undefined; retry: () => void } {
  const load = useLoad();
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
  }, [search, attempt, load]);
  const retry = () => {
    setResults(undefined);
    setAttempt((count) => count + 1);
  };
  return { results: search === "" ? undefined : results, retry };
}

/** A food with its last changes, as of the last answer about it. */
export function useDetails(foodId: string) {
  const load = useLoad();
  const { answers, learn } = useStock();
  // An answer from before the sheet was opened can be old.
  const [before] = useState(() => answers.get(foodId));
  const answered = answers.get(foodId);
  const details = answered === before ? undefined : answered;
  const [isFailed, setIsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = load<StockAnswer>(`/vorrat/${foodId}`, (loaded) => (loaded?.details ? learn(loaded.details) : setIsFailed(true)));
    return request.stop;
  }, [foodId, attempt, learn, load]);
  const retry = () => {
    setIsFailed(false);
    setAttempt((count) => count + 1);
  };
  return { details, isFailed: isFailed && !details, retry };
}

/** When the page was read that was last on the screen. */
let lastRead = "";
/** Longer than a page takes to come. */
const JUST_NOW_MS = 10_000;

/**
 * Gets the page again if it does not know the latest: one that the browser brings back from its memory, or one
 * that was on its way while a tick on the shopping list was saved.
 */
export function useLatestStock(readAt: string) {
  const router = useRouter();
  const { boughtAt } = useStock();
  useEffect(() => {
    if (readAt <= lastRead) router.refresh();
    // Also of an older page: if the clock of the server goes back, no page would ever be new enough.
    lastRead = readAt;
  }, [readAt, router]);
  useEffect(() => {
    if (Date.now() - boughtAt < JUST_NOW_MS) router.refresh();
  }, [boughtAt, router]);
}
