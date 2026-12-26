/** Waits for an event, but no longer than `ms`, and says whether it came. Fails when the signal aborts. */
export function waitFor(
  event: { on: EventTarget; name: string } | null,
  signal: AbortSignal,
  ms?: number,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const over = new AbortController();
    const end = (settle: () => void) => () => {
      clearTimeout(timer);
      over.abort();
      settle();
    };
    const timer = ms === undefined ? undefined : setTimeout(end(() => resolve(false)), ms);
    event?.on.addEventListener(event.name, end(() => resolve(true)), { signal: over.signal });
    signal.addEventListener("abort", end(() => reject(signal.reason)), { signal: over.signal });
  });
}

export const pause = (ms: number, signal: AbortSignal) => waitFor(null, signal, ms);
