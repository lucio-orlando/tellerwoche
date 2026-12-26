import { askServer } from "@/client/ask-server";
import { patiently } from "@/client/patiently";

/**
 * Loads what one of our routes has to say, but does not wait for ever: "failed" if there is no connection, no
 * answer in time or an error. Whoever was signed out meanwhile gets to the login instead. After the returned
 * function was called, nothing comes any more.
 */
export function load<T>(url: string, onEnd: (answer: T | "failed") => void): () => void {
  let isStopped = false;
  const get = async () => {
    const response = await askServer(url);
    return { status: response.status, answer: response.ok ? ((await response.json()) as T) : ("failed" as const) };
  };
  void patiently(get())
    .catch(() => ({ status: null, answer: "failed" as const }))
    .then(({ status, answer }) => {
      if (isStopped) return;
      // On this device or from another one.
      if (status === 401) return location.assign("/login");
      onEnd(answer);
    });
  return () => {
    isStopped = true;
  };
}
