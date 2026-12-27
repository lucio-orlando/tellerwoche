"use client";

import { ShoppingBasket } from "lucide-react";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { todayInZurich } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import type { ListView } from "@/server/shopping";
import { useSections } from "../sections";
import { useStock } from "../vorrat/stock-provider";
import { AddItem } from "./add-item";
import { ItemSheet } from "./item-sheet";
import { LineGroup } from "./line-group";
import { ListBar, ListSide } from "./list-actions";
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
  const sections = layout.open.flatMap(({ key, ids }) => (key === "own" ? [] : [{ key, ids }]));
  const own = layout.open.find(({ key }) => key === "own")?.ids ?? [];
  const { settled } = layout;
  const earlyTaps = useEarlyTaps(isMoving, ({ id, isOnTick }) => {
    const row = rows.find((one) => one.id === id);
    if (row && isOnTick) store.toggle(row);
    else if (row) store.open(id);
  });

  const isAllDone = !hasEnded && layout.open.length === 0 && layout.settled.length > 0;
  const scan = isAllDone ? "none" : hasEnded ? "quiet" : "main";
  return (
    <div {...earlyTaps} className="@container isolate">
      {/* On a phone, the boxes for the columns are not there, so that the header stays in sight down to the end. */}
      <div
        className={`max-wide:contents wide:grid wide:grid-cols-[minmax(0,1fr)_clamp(15.5rem,26vw,21.875rem)] wide:grid-rows-[auto_1fr] wide:gap-x-[clamp(2.5rem,4.7vw,4rem)] ${isMoving ? "pointer-events-none" : ""}`}
      >
        <div className="max-wide:contents">
          <ListHeader list={list} rows={rows} withDate={tags.withDate} />
          <div className="grid grid-cols-[minmax(0,1fr)] gap-5.5 pt-3 wide:pt-3.5">
            {hasEnded && <Ended list={list} />}
            {isAllDone && <AllDone list={list} rows={rows} />}
            {!hasEnded && layout.open.length === 0 && !isAllDone && <NothingMissing list={list} />}
            <div className="*:mb-5.5 *:break-inside-avoid *:last:mb-0 wide:columns-[15rem_2] wide:gap-x-[clamp(1.75rem,3.5vw,3rem)]">
              {sections.map(({ key, ids }) => <LineGroup key={key} title={sectionNames.get(key) ?? t.sections[key]} ids={ids} {...lines} />)}
              <div className={own.length === 0 ? "wide:hidden" : ""}>
                <LineGroup title={t.shopping.own} ids={own} {...lines}>
                  <li className="wide:hidden">
                    <AddItem look="line" ref={field} onAdd={store.add} />
                  </li>
                </LineGroup>
              </div>
            </div>
            {!hasEnded && <Uncovered list={list} />}
          </div>
        </div>
        <div className="max-wide:contents wide:row-span-2">
          <ListSide scan={scan} onAdd={store.add} />
          {settled.length > 0 && (
            <div className="mt-10 wide:mt-3">
              <LineGroup title={<BasketTitle />} ids={settled} {...lines} isSettled />
            </div>
          )}
        </div>
        <div className="mt-10 wide:w-[calc(50%-1.5rem)] wide:min-w-60">
          <ListOptions list={list} mealDays={mealDays} hasEarlier={hasEarlier} />
        </div>
      </div>
      <ListBar scan={scan} onNote={() => field.current!.focus()} />
      <ItemSheet row={rows.find(({ itemIds }) => opened !== null && itemIds.includes(opened)) ?? null} meals={list.meals} today={today} onClose={() => store.open(null)} />
    </div>
  );
}

function BasketTitle() {
  const { t } = useI18n();
  return (
    <span className="flex items-center gap-2">
      <ShoppingBasket className="size-5" aria-hidden="true" />
      {t.shopping.settled}
    </span>
  );
}
