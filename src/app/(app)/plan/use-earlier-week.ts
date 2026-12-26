import { useEffect, useState } from "react";
import type { EarlierWeek } from "@/server/take-over";
import { load } from "./load";

/** "failed" if it could not be loaded, and null if there is no week with meals. */
type Result = EarlierWeek | "failed" | null;

/** What there was so many weeks before this Monday, or in the last week with meals. Undefined while it is loading. */
export function useEarlierWeek(monday: string, weeksAgo: number | undefined): { result: Result | undefined; reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const wanted = `${monday} ${weeksAgo} ${attempt}`;
  const [loaded, setLoaded] = useState<{ wanted: string; result: Result }>();
  useEffect(() => {
    const request = new AbortController();
    const search = new URLSearchParams({ woche: monday, ...(weeksAgo && { vor: String(weeksAgo) }) });
    void load<{ week: EarlierWeek | null }>(`/plan/uebernehmen?${search}`, request).then((answer) => {
      if (answer) setLoaded({ wanted, result: answer === "failed" ? answer : answer.week });
    });
    return () => request.abort();
  }, [monday, weeksAgo, wanted]);
  return { result: loaded?.wanted === wanted ? loaded.result : undefined, reload: () => setAttempt((count) => count + 1) };
}
