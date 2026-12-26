import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { storesByPerson } from "@/client/stores-by-person";

function createStore() {
  let isUnsaved = false;
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    isUnsaved: () => isUnsaved,
    set: (next: boolean) => {
      isUnsaved = next;
      listeners.forEach((listener) => listener());
    },
  };
}

let page: EventTarget;
const asks = () => !page.dispatchEvent(new Event("beforeunload", { cancelable: true }));

beforeEach(() => {
  page = new EventTarget();
  vi.stubGlobal("window", page);
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));
});
afterEach(() => void vi.unstubAllGlobals());

test("each person keeps a store, and nobody gets the one of somebody else", () => {
  const storeOf = storesByPerson(createStore, (store) => store.isUnsaved());
  const mine = storeOf("a");
  expect(storeOf("b")).not.toBe(mine);
  expect(storeOf("a")).toBe(mine);
});

test("the page asks before it closes while anybody has something unsaved, whoever is signed in", () => {
  const storeOf = storesByPerson(createStore, (store) => store.isUnsaved());
  const [mine, theirs] = [storeOf("a"), storeOf("b")];
  expect(asks()).toBe(false);
  mine.set(true);
  mine.set(true);
  theirs.set(true);
  theirs.set(false);
  expect(asks()).toBe(true);
  mine.set(false);
  expect(asks()).toBe(false);
});

test("two kinds of stores do not silence each other", () => {
  const scans = storesByPerson(createStore, (store) => store.isUnsaved())("a");
  const ticks = storesByPerson(createStore, (store) => store.isUnsaved())("a");
  scans.set(true);
  ticks.set(true);
  ticks.set(false);
  expect(asks()).toBe(true);
});

test("a server, which has many people, keeps none", () => {
  vi.unstubAllGlobals();
  const storeOf = storesByPerson(createStore, (store) => store.isUnsaved());
  expect(storeOf("a")).not.toBe(storeOf("a"));
});
