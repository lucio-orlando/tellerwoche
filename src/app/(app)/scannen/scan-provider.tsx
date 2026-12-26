"use client";

import { createContext, type ReactNode, use, useEffect, useState, useSyncExternalStore } from "react";
import { useStock } from "../vorrat/stock-provider";
import { scanServerFor } from "./scan-server";
import { createScanStore, hasUnfinished, type ScanEntry, type ScanStore } from "./scan-store";

/**
 * By person, as long as the app is open. Whoever comes back through the login still has what was waiting then,
 * and whoever else signs in has nothing to do with it.
 */
const stores = new Map<string, ScanStore>();

function storeOf(personId: string): ScanStore {
  const store = stores.get(personId) ?? createScanStore(scanServerFor(personId));
  // A server has many people, and draws each page anew.
  if (typeof window !== "undefined") stores.set(personId, store);
  return store;
}

const ScanContext = createContext<ScanStore | null>(null);

/**
 * Around all pages, so that scans still reach the server when somebody goes on to another one. If they do not,
 * `ScanNote` says so there as well. Give it the person as its key too.
 */
export function ScanProvider({ personId, children }: { personId: string; children: ReactNode }) {
  const [store] = useState(() => storeOf(personId));
  const isUnfinished = hasUnfinished(useSyncExternalStore(store.subscribe, store.getEntries, store.getEntries));
  const { learn } = useStock();
  useEffect(() => store.onStock(learn), [store, learn]);
  useEffect(() => {
    addEventListener("online", store.retryLost);
    return () => removeEventListener("online", store.retryLost);
  }, [store]);
  useEffect(() => {
    if (!isUnfinished) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [isUnfinished]);
  return <ScanContext value={store}>{children}</ScanContext>;
}

/** The scans, the newest first, and what can be done with them. */
export function useScans(): { entries: readonly ScanEntry[]; store: ScanStore } {
  const store = use(ScanContext);
  if (!store) throw new Error("useScans needs a ScanProvider around it");
  return { entries: useSyncExternalStore(store.subscribe, store.getEntries, store.getEntries), store };
}
