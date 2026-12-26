import { PATIENCE_MS } from "@/forms/use-timed-action";

/**
 * Loads what one of our routes has to say, but does not wait for ever: "failed" if there is no connection, no
 * answer in time or an error. Undefined if nobody needs it any more, as `request` was aborted or as somebody who
 * was signed out is on the way to the login.
 */
export async function load<T>(url: string, request: AbortController): Promise<T | "failed" | undefined> {
  let isLate = false;
  const timer = setTimeout(() => {
    isLate = true;
    request.abort();
  }, PATIENCE_MS);
  try {
    const response = await fetch(url, { signal: request.signal });
    // Signed out meanwhile, on this device or from another one.
    if (response.status === 401) return void location.assign("/login");
    return response.ok ? ((await response.json()) as T) : "failed";
  } catch {
    return request.signal.aborted && !isLate ? undefined : "failed";
  } finally {
    clearTimeout(timer);
  }
}
