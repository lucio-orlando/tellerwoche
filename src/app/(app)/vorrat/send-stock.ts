import { askServer } from "@/client/ask-server";
import { patiently } from "@/client/patiently";
import { PERSON_HEADER } from "@/person-header";
import type { StockAnswer, StockServer } from "./stock-store";

/** The stock as this person sees and changes it. If somebody else has signed in meanwhile, the server refuses. */
export function stockServerFor(personId: string): StockServer {
  const ask = async (foodId: string, request: RequestInit = {}): Promise<StockAnswer> => {
    const headers = { ...request.headers, [PERSON_HEADER]: personId };
    try {
      return await patiently(askServer(`/vorrat/${foodId}`, { ...request, headers }).then(answerOf));
    } catch {
      return { error: "unconfirmed" };
    }
  };
  return {
    say: (foodId, said) => ask(foodId, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(said) }),
    read: (foodId) => ask(foodId),
  };
}

// It can have failed after the change was stored.
const answerOf = async (response: Response): Promise<StockAnswer> => (response.status >= 500 ? { error: "unconfirmed" } : response.json());
