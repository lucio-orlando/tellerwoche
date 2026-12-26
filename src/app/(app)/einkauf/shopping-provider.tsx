"use client";

import { createContext, type ReactNode, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { ListView } from "@/server/shopping";
import { listServerFor } from "./list-server";
import { createShoppingStore, type ShoppingStore } from "./shopping-store";

const POLL_MS = 5000;

/**
 * By person, as long as the app is open. Whoever comes back through the login still has what was waiting then,
 * and whoever else signs in has nothing to do with it.
 */
const stores = new Map<string, ShoppingStore>();

function storeOf(personId: string): ShoppingStore {
  const known = stores.get(personId);
  if (known) return known;
  const store = createShoppingStore(listServerFor(personId));
  // A server has many people, and draws each page anew.
  if (typeof window !== "undefined") {
    stores.set(personId, store);
    store.subscribe(warnIfUnsaved);
  }
  return store;
}

/** The browser asks before it closes the page, also at the login or while somebody else is signed in. */
function warnIfUnsaved() {
  const hasUnsaved = [...stores.values()].some((store) => store.getState().unsaved > 0);
  if (hasUnsaved) addEventListener("beforeunload", warn);
  else removeEventListener("beforeunload", warn);
}

const warn = (event: BeforeUnloadEvent) => event.preventDefault();

const StoreContext = createContext<ShoppingStore | null>(null);

/**
 * Around the whole app, so that ticks still reach the server when somebody goes on to another page. If they do
 * not, `TroubleNote` says so there as well. Give it the person as its key too.
 */
export function ShoppingProvider({ personId, children }: { personId: string; children: ReactNode }) {
  const [store] = useState(() => storeOf(personId));
  useEffect(() => {
    store.wake();
    const wake = () => document.visibilityState === "visible" && store.wake();
    addEventListener("online", wake);
    addEventListener("pageshow", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      removeEventListener("online", wake);
      removeEventListener("pageshow", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [store]);
  return <StoreContext value={store}>{children}</StoreContext>;
}

export function useShoppingStore(): ShoppingStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useShoppingStore needs a ShoppingProvider above it");
  return store;
}

/** The list as it is now, starting with the one that the page has brought. Others tick as well, so it is read again and again. */
export function useList(initial: ListView | null): ListView | null {
  const store = useShoppingStore();
  const { list } = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  useEffect(() => {
    store.enter(initial);
    // Going back shows a page from a while ago.
    void store.read();
    return () => store.leave();
  }, [store, initial]);
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && void store.read(), POLL_MS);
    return () => clearInterval(timer);
  }, [store]);
  return list === undefined ? initial : list;
}
