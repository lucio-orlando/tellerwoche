import { useEffect, useEffectEvent } from "react";

/** Calls `read` again and again, but only while somebody can see the page. A phone in a pocket asks for nothing. */
export function useWhileVisible(read: () => void, everyMs: number) {
  const readNow = useEffectEvent(read);
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && readNow(), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
}
