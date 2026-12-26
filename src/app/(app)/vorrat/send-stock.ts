import { PATIENCE_MS } from "@/forms/use-timed-action";
import type { Said, StockAnswer } from "./stock-store";

/** Never fails: no answer in time is an answer as well. */
export async function sendStock(foodId: string, said: Said): Promise<StockAnswer> {
  try {
    const response = await fetch(`/vorrat/${foodId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(said),
      signal: AbortSignal.timeout(PATIENCE_MS),
    });
    if (response.status === 401) return { error: "signedOut" };
    if (response.status >= 500) return { error: "unavailable" };
    return (await response.json()) as StockAnswer;
  } catch {
    return { error: "noConnection" };
  }
}
