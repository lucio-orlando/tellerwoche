import { useEffect, useState } from "react";
import type { Choices } from "./auswahl/route";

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
    const load = async () => {
      try {
        const response = await fetch(`/plan/auswahl?${new URLSearchParams({ tag: day, suche: search })}`, { signal: request.signal });
        // Signed out meanwhile, on this device or from another one.
        if (response.status === 401) return location.assign("/login");
        if (!response.ok) throw new Error(String(response.status));
        setResults({ search, choices: await response.json() });
      } catch {
        if (!request.signal.aborted) setResults({ search, choices: null });
      }
    };
    // The first list comes at once, and only typing waits for the next letter.
    const timer = setTimeout(load, search ? PAUSE_MS : 0);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [day, search, attempt]);
  return { results, retry: () => setAttempt((count) => count + 1) };
}
