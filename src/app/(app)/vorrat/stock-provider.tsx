"use client";

import { createContext, type ReactNode, use, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useShoppingStore } from "../einkauf/shopping-provider";
import { stockServerFor } from "./send-stock";
import { createStockStore, type StockStore } from "./stock-store";

/**
 * By person, as long as the app is open. Whoever comes back through the login still learns what was not saved,
 * and whoever else signs in has nothing to do with it.
 */
const stores = new Map<string, StockStore>();

function storeOf(personId: string): StockStore {
  const store = stores.get(personId) ?? createStockStore(stockServerFor(personId));
  // A server has many people, and draws each page anew.
  if (typeof window !== "undefined") stores.set(personId, store);
  return store;
}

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
