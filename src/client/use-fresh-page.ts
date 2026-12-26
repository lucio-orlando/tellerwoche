import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent } from "react";

/** A short look at another app should not reload anything. */
const STALE_MS = 60_000;

/**
 * Gets the page again when somebody comes back to it, as others change things too and the day may have
 * changed. An open sheet stays as it is, because it holds what is typed itself.
 */
export function useFreshPage() {
  const router = useRouter();
  useComingBack(() => router.refresh());
}

/** Calls `onBack` when somebody comes back to the page and the last time is long enough ago. */
export function useComingBack(onBack: () => void, staleMs = STALE_MS) {
  const back = useEffectEvent(onBack);
  useEffect(() => {
    let loadedAt = Date.now();
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - loadedAt < staleMs) return;
      loadedAt = Date.now();
      back();
    };
    document.addEventListener("visibilitychange", refresh);
    // A phone can bring the page back from its memory without the event above.
    window.addEventListener("pageshow", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [staleMs]);
}
