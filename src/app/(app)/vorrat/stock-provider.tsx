"use client";

import { createContext, type ReactNode, use, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { storesByPerson } from "@/client/stores-by-person";
import { useShoppingStore } from "../einkauf/shopping-provider";
import { stockServerFor } from "./send-stock";
import { countUnsaved, createStockStore, type StockStore } from "./stock-store";

const storeOf = storesByPerson(
  (personId) => createStockStore(stockServerFor(personId)),
  (store) => countUnsaved(store.getNews()) > 0,
);

type Shared = {
  store: StockStore;
  personId: string;
  /** When a tick on the shopping list was last saved, in milliseconds. */
  boughtAt: number;
};
const StockContext = createContext<Shared | null>(null);

/**
 * Around all pages, as whoever leaves the stock before an answer still has to hear of a failure. Give it the
 * person as its key too.
 */
export function StockProvider({ personId, children }: { personId: string; children: ReactNode }) {
  const [store] = useState(() => storeOf(personId));
  // Nobody could read for them while they were not signed in.
  useEffect(() => store.readUnsure(), [store]);
  const boughtAt = useBoughtAt();
  const value = useMemo(() => ({ store, personId, boughtAt }), [store, personId, boughtAt]);
  return <StockContext value={value}>{children}</StockContext>;
}

function useBoughtAt(): number {
  const shopping = useShoppingStore();
  const [boughtAt, setBoughtAt] = useState(0);
  useEffect(() => {
    let before = shopping.getState().unsaved;
    return shopping.subscribe(() => {
      const { unsaved } = shopping.getState();
      if (unsaved < before) setBoughtAt(Date.now());
      before = unsaved;
    });
  }, [shopping]);
  return boughtAt;
}

/** What was said about the stock and what came of it, with the ways to say more, and the person of this page. */
export function useStock() {
  const value = use(StockContext);
  if (!value) throw new Error("useStock needs a StockProvider around it");
  const { store, ...shared } = value;
  return { ...store, ...useSyncExternalStore(store.subscribe, store.getNews, store.getNews), ...shared };
}
