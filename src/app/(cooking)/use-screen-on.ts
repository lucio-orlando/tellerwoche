import { useEffect } from "react";

/**
 * Keeps the screen on as long as the page is open and in view. Browsers take the lock away when the page is
 * hidden, so it is asked for again afterwards. Where there is none, or the battery is low, the screen goes dark
 * as it always does, and nobody has to be told.
 */
export function useScreenOn() {
  useEffect(() => {
    // One request after the other, so that no lock is left behind.
    let lock = Promise.resolve<WakeLockSentinel | null>(null);
    const ask = () => {
      lock = lock.then(async (held) => {
        if (document.visibilityState !== "visible" || (held && !held.released)) return held;
        // Missing in older browsers, and without HTTPS.
        return navigator.wakeLock?.request("screen").catch(() => null) ?? null;
      });
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      document.removeEventListener("visibilitychange", ask);
      void lock.then((held) => held?.release());
    };
  }, []);
}
