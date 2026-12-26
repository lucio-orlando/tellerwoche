import { useEffect, useState } from "react";
import type { EarlierWeek } from "@/server/take-over";

/** "failed" if it could not be loaded, and null if there is no week with meals. */
type Result = EarlierWeek | "failed" | null;

/** What there was so many weeks before this Monday, or in the last week with meals. Undefined while it is loading. */
export function useEarlierWeek(monday: string, weeksAgo: number | undefined): { result: Result | undefined; reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const wanted = `${monday} ${weeksAgo} ${attempt}`;
  const [loaded, setLoaded] = useState<{ wanted: string; result: Result }>();
  useEffect(() => {
    const request = new AbortController();
    const load = async () => {
      const search = new URLSearchParams({ woche: monday, ...(weeksAgo && { vor: String(weeksAgo) }) });
      try {
        const response = await fetch(`/plan/uebernehmen?${search}`, { signal: request.signal });
        // Signed out meanwhile, on this device or from another one.
        if (response.status === 401) return location.assign("/login");
        if (!response.ok) throw new Error(String(response.status));
        const { week } = (await response.json()) as { week: EarlierWeek | null };
        setLoaded({ wanted, result: week });
      } catch {
        if (!request.signal.aborted) setLoaded({ wanted, result: "failed" });
      }
    };
    void load();
    return () => request.abort();
  }, [monday, weeksAgo, wanted]);
  return { result: loaded?.wanted === wanted ? loaded.result : undefined, reload: () => setAttempt((count) => count + 1) };
}
