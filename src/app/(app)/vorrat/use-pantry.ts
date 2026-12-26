import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { askServer } from "@/client/ask-server";
import { patiently } from "@/client/patiently";
import { useLookAgain } from "@/client/use-look-again";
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
      let isStopped = false;
      const get = async () => {
        const response = await askServer(path, { headers: { [PERSON_HEADER]: personId } });
        return { status: response.status, answer: response.ok ? ((await response.json()) as T) : null };
      };
      void patiently(get())
        .catch(() => ({ status: null, answer: null }))
        .then(({ status, answer }) => {
          if (isStopped) return;
          if (status === 401) location.assign("/login");
          if (status === 409) router.refresh();
          onEnd(answer);
        });
      return {
        stop: () => {
          isStopped = true;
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
  const lookAgain = useLookAgain();
  const { boughtAt } = useStock();
  useEffect(() => {
    if (readAt <= lastRead) lookAgain();
    // Also of an older page: if the clock of the server goes back, no page would ever be new enough.
    lastRead = readAt;
  }, [readAt, lookAgain]);
  useEffect(() => {
    if (Date.now() - boughtAt < JUST_NOW_MS) lookAgain();
  }, [boughtAt, lookAgain]);
}
