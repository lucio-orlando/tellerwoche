import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** A short look at another app should not reload anything. */
const STALE_MS = 60_000;

/**
 * Gets the page again when somebody comes back to it, as others change things too and the day may have
 * changed. An open sheet stays as it is, because it holds what is typed itself.
 */
export function useFreshPage() {
  const router = useRouter();
  useEffect(() => {
    let loadedAt = Date.now();
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - loadedAt < STALE_MS) return;
      loadedAt = Date.now();
      router.refresh();
    };
    document.addEventListener("visibilitychange", refresh);
    // A phone can bring the page back from its memory without the event above.
    window.addEventListener("pageshow", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [router]);
}
