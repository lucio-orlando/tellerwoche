"use client";

import { createContext, type ReactNode, use, useState, useSyncExternalStore } from "react";
import { sendStock } from "./send-stock";
import { createStockStore, type StockStore } from "./stock-store";

const StockContext = createContext<StockStore | null>(null);

/** Around all pages, as whoever leaves the stock before an answer still has to hear of a failure. */
export function StockProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => createStockStore(sendStock));
  return <StockContext value={store}>{children}</StockContext>;
}

/** What was said about the stock and what came of it, with `tap` and `save` to say more. */
export function useStock() {
  const store = use(StockContext);
  if (!store) throw new Error("useStock needs a StockProvider around it");
  return { ...store, ...useSyncExternalStore(store.subscribe, store.getNews, store.getNews) };
}
