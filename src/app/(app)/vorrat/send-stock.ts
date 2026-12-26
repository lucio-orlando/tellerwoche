import { PATIENCE_MS } from "@/forms/use-timed-action";
import type { PantryDetails } from "@/server/pantry";
import type { StockAnswer, StockServer } from "./stock-store";

export const stockServer: StockServer = {
  say: (foodId, said) => {
    const change = { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(said) };
    return ask(foodId, change, (body) => body as StockAnswer);
  },
  read: (foodId) => ask(foodId, {}, (body) => (body ? { details: body as PantryDetails } : { error: "notFound" })),
};

async function ask(foodId: string, request: RequestInit, answerOf: (body: unknown) => StockAnswer): Promise<StockAnswer> {
  try {
    const response = await fetch(`/vorrat/${foodId}`, { ...request, signal: AbortSignal.timeout(PATIENCE_MS) });
    if (response.status === 401) return { error: "signedOut" };
    // It can have failed after the change was stored.
    if (response.status >= 500) return { error: "unconfirmed" };
    return answerOf(await response.json());
  } catch {
    return { error: "unconfirmed" };
  }
}
