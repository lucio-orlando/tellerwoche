import { useEffect, useState } from "react";
import type { Choices } from "./auswahl/route";
import { load } from "./load";

const PAUSE_MS = 150;

type Results = { search: string; choices: Choices | null };

/**
 * What can be planned on this day. While a new search runs, the last results stay, so that the list does not
 * flicker. `choices` is null if they could not be loaded.
 */
export function useChoices(day: string, search: string): { results: Results | undefined; retry: () => void } {
  const [results, setResults] = useState<Results>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    const ask = async () => {
      const choices = await load<Choices>(`/plan/auswahl?${new URLSearchParams({ tag: day, suche: search })}`, request);
      if (choices) setResults({ search, choices: choices === "failed" ? null : choices });
    };
    // The first list comes at once, and only typing waits for the next letter.
    const timer = setTimeout(ask, search ? PAUSE_MS : 0);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [day, search, attempt]);
  const retry = () => {
    setResults(undefined);
    setAttempt((count) => count + 1);
  };
  return { results, retry };
}
