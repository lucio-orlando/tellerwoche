"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { todayInZurich } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import type { ListView } from "@/server/shopping";
import { useSections } from "../sections";
import { useStock } from "../vorrat/stock-provider";
import { AddItem } from "./add-item";
import { ItemSheet } from "./item-sheet";
import { LineGroup } from "./line-group";
import { coveredDays, daysOfRow, needsDate } from "./list-days";
import { ListHeader } from "./list-header";
import { ListOptions } from "./list-options";
import { AllDone, Ended, NothingMissing, Uncovered } from "./list-states";
import { NoList } from "./no-list";
import { type Row, rowsOf } from "./rows";
import { useList, useShoppingStore } from "./shopping-provider";
import { useEarlyTaps } from "./use-early-taps";
import { useSteadyLayout } from "./use-steady-layout";

type ScreenProps = {
  initial: ListView | null;
  /** The days from today on with a meal to shop for. */
  mealDays: string[];
  hasEarlier: boolean;
};

export function ShoppingScreen({ initial, mealDays, hasEarlier }: ScreenProps) {
  const list = useList(initial);
  useStockAnswers();
  // Another list starts from the top, and nothing of the old one stays in its place.
  return list ? <ShoppingList key={list.id} list={list} mealDays={mealDays} hasEarlier={hasEarlier} /> : <NoList hasPlan={mealDays.length > 0} />;
}

/** Whoever says that something is used up and goes on to the list can be here before that is saved. */
function useStockAnswers() {
  const store = useShoppingStore();
  const { getNews, subscribe } = useStock();
  useEffect(() => {
    let { answers } = getNews();
    return subscribe(() => {
      if (getNews().answers === answers) return;
      answers = getNews().answers;
      void store.refresh();
    });
  }, [store, getNews, subscribe]);
}

function ShoppingList({ list, mealDays, hasEarlier }: Omit<ScreenProps, "initial"> & { list: ListView }) {
  const { t } = useI18n();
  const store = useShoppingStore();
  const rows = useMemo(() => rowsOf(list.items), [list.items]);
  const sectionNames = new Map(useSections().map(({ section, name }) => [section, name]));
  const { layout, isMoving, placed, hasEnded, rowOf, isLeaving } = useSteadyLayout(rows, list.meals, list.hasEnded);
  const { opened } = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const field = useRef<HTMLInputElement>(null);

  const today = todayInZurich();
  const tags = { today, withDate: needsDate(coveredDays(list, placed.meals, today)) };
  const daysOf = (row: Row) => daysOfRow(row, placed.meals);
  const lines = { rowOf, daysOf, isLeaving, tags, onToggle: store.toggle, onOpen: ({ id }: Row) => store.open(id) };
  const earlyTaps = useEarlyTaps(isMoving, ({ id, isOnTick }) => {
    const row = rows.find((one) => one.id === id);
    if (row && isOnTick) store.toggle(row);
    else if (row) store.open(id);
  });
  const isEverythingSettled = layout.open.length === 0;
  const own = layout.open.find(({ key }) => key === "own");

  return (
    <div {...earlyTaps} className="@container isolate max-w-5xl">
      <ListHeader list={list} rows={rows} onAdd={() => field.current?.focus()} />
      <div className={`grid grid-cols-[minmax(0,1fr)] items-start gap-x-8 gap-y-6 wide:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] ${isMoving ? "pointer-events-none" : ""}`}>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
          {hasEnded && <Ended list={list} />}
          {!hasEnded && isEverythingSettled && (layout.settled.length > 0 ? <AllDone list={list} rows={rows} /> : <NothingMissing list={list} />)}
          {layout.open.map(({ key, ids }) => key !== "own" && <LineGroup key={key} title={sectionNames.get(key) ?? t.sections[key]} ids={ids} {...lines} />)}
          <LineGroup title={t.shopping.own} ids={own?.ids ?? []} {...lines}>
            <li>
              <AddItem ref={field} onAdd={store.add} />
            </li>
          </LineGroup>
          {!hasEnded && <Uncovered list={list} />}
        </div>
        <div className="flex flex-col gap-6">
          {layout.settled.length > 0 && <LineGroup title={t.shopping.settled} ids={layout.settled} {...lines} isSettled />}
          {/* Beside the list, the end of a long column would be out of sight. */}
          <div className="wide:-order-1">
            <ListOptions list={list} mealDays={mealDays} hasEarlier={hasEarlier} />
          </div>
        </div>
      </div>
      <ItemSheet row={rows.find(({ itemIds }) => opened !== null && itemIds.includes(opened)) ?? null} meals={list.meals} today={today} onClose={() => store.open(null)} />
    </div>
  );
}
