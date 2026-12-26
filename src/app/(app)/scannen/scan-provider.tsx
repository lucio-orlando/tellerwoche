"use client";

import { createContext, type ReactNode, use, useEffect, useState, useSyncExternalStore } from "react";
import { storesByPerson } from "@/client/stores-by-person";
import { useStock } from "../vorrat/stock-provider";
import { scanServerFor } from "./scan-server";
import { countUnfinished, createScanStore, type ScanEntry, type ScanStore } from "./scan-store";

const storeOf = storesByPerson(
  (personId) => createScanStore(scanServerFor(personId)),
  (store) => countUnfinished(store.getEntries()) > 0,
);

const ScanContext = createContext<ScanStore | null>(null);

/**
 * Around all pages, so that scans still reach the server when somebody goes on to another one. If they do not,
 * `ScanNote` says so there as well. Give it the person as its key too.
 */
export function ScanProvider({ personId, children }: { personId: string; children: ReactNode }) {
  const [store] = useState(() => storeOf(personId));
  const { learn } = useStock();
  useEffect(() => store.onStock(learn), [store, learn]);
  useEffect(() => {
    // Whoever has just signed in again may have left something that only they can send.
    store.retryLost();
    addEventListener("online", store.retryLost);
    return () => removeEventListener("online", store.retryLost);
  }, [store]);
  return <ScanContext value={store}>{children}</ScanContext>;
}

/** The scans, the newest first, and what can be done with them. */
export function useScans(): { entries: readonly ScanEntry[]; store: ScanStore } {
  const store = use(ScanContext);
  if (!store) throw new Error("useScans needs a ScanProvider around it");
  return { entries: useSyncExternalStore(store.subscribe, store.getEntries, store.getEntries), store };
}
