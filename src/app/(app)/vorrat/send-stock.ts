import { PATIENCE_MS } from "@/forms/use-timed-action";
import { PERSON_HEADER } from "@/person-header";
import type { StockAnswer, StockServer } from "./stock-store";

/** The stock as this person sees and changes it. If somebody else has signed in meanwhile, the server refuses. */
export function stockServerFor(personId: string): StockServer {
  const ask = async (foodId: string, request: RequestInit = {}): Promise<StockAnswer> => {
    const headers = { ...request.headers, [PERSON_HEADER]: personId };
    try {
      const response = await fetch(`/vorrat/${foodId}`, { ...request, headers, signal: AbortSignal.timeout(PATIENCE_MS) });
      // It can have failed after the change was stored.
      return response.status >= 500 ? { error: "unconfirmed" } : ((await response.json()) as StockAnswer);
    } catch {
      return { error: "unconfirmed" };
    }
  };
  return {
    say: (foodId, said) => ask(foodId, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(said) }),
    read: (foodId) => ask(foodId),
  };
}
