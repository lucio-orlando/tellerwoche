"use client";

import { ShoppingBasket } from "lucide-react";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { todayInZurich } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import type { ListView } from "@/server/shopping";
import { useStock } from "../vorrat/stock-provider";
import { DayFilter } from "./day-filter";
import { linesInSight } from "./in-sight";
import { ItemSheet } from "./item-sheet";
import { LineGroup } from "./line-group";
import { ListBar, ListSide, ListTop } from "./list-actions";
import { coveredDays, daysOfRow, needsDate, openDays } from "./list-days";
import { ListHeader } from "./list-header";
import { ListOptions } from "./list-options";
import { AllDone, Ended, ForDay, NothingMissing, Uncovered } from "./list-states";
import { NoList } from "./no-list";
import { OpenGroups } from "./open-groups";
import { type Row, rowsOf } from "./rows";
import { useList, useShoppingStore } from "./shopping-provider";
import { useDayChoice } from "./use-day-choice";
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

/** So many buttons fit in one row. More of them would take too much of the screen to stay in sight. */
const DAYS_IN_A_ROW = 7;

function ShoppingList({ list, mealDays, hasEarlier }: Omit<ScreenProps, "initial"> & { list: ListView }) {
  const store = useShoppingStore();
  const rows = useMemo(() => rowsOf(list.items), [list.items]);
  const { layout, isMoving, placed, hasEnded, rowOf, isLeaving } = useSteadyLayout(rows, list.meals, list.hasEnded);
  const { opened } = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const days = openDays(placed.rows, placed.meals);
  const { day, hasRunOut, choose } = useDayChoice(days);
  const field = useRef<HTMLInputElement>(null);
  const start = useRef<HTMLDivElement>(null);

  const today = todayInZurich();
  const tags = { today, withDate: needsDate(coveredDays(list, placed.meals, today)) };
  const daysOf = (row: Row) => daysOfRow(row, placed.meals);
  const lines = { rowOf, daysOf, isLeaving, tags, onToggle: store.toggle, onOpen: ({ id }: Row) => store.open(id) };
  const inView = (ids: string[]) => (day === null ? ids : ids.filter((id) => daysOf(rowOf(id).asPlaced).includes(day)));
  const settled = inView(layout.settled);
  const earlyTaps = useEarlyTaps(isMoving, ({ id, isOnTick }) => {
    const row = rows.find((one) => one.id === id);
    if (row && isOnTick) store.toggle(row);
    else if (row) store.open(id);
  });

  const chooseDay = (next: string | null, button: HTMLElement) => {
    flushSync(() => choose(next));
    // Whoever has scrolled down starts with the first line of what is in view now.
    const hidden = button.getBoundingClientRect().bottom - start.current!.getBoundingClientRect().top;
    if (hidden > 0) scrollBy({ top: -hidden, behavior: "instant" });
  };
  // What somebody writes down belongs to no day, so it could not be seen among the lines of one.
  const goToField = () => {
    flushSync(() => choose(null));
    field.current!.focus();
  };
  const add = (text: string) => {
    store.add(text);
    choose(null);
  };

  // Other lines have come back below a finger that was about to tick one of the chosen day.
  const calm = hasRunOut ? "animate-calm" : "";
  const sticks = days.length <= DAYS_IN_A_ROW;
  const inSight = linesInSight(sticks);
  const isAllDone = !hasEnded && layout.open.length === 0 && layout.settled.length > 0;
  const scan = isAllDone ? "none" : hasEnded ? "quiet" : "main";
  const options = <ListOptions list={list} mealDays={mealDays} hasEarlier={hasEarlier} />;
  return (
    <div {...earlyTaps} className="@container isolate">
      {/* On a phone, the boxes for the columns are not there, so that the header stays in sight down to the end. */}
      <div
        className={`max-wide:contents wide:grid wide:grid-cols-[minmax(0,1fr)_clamp(15.5rem,26vw,21.875rem)] wide:gap-x-[clamp(2.5rem,4.7vw,4rem)] ${isMoving ? "pointer-events-none" : ""}`}
      >
        <div className="max-wide:contents">
          <ListHeader list={list} rows={rows} today={today} sticks={sticks}>
            {days.length > 0 && <DayFilter days={days} tags={tags} chosen={day} onChoose={chooseDay} />}
          </ListHeader>
          <ListTop scan={scan} onNote={goToField} />
          <div ref={start} className={`grid grid-cols-[minmax(0,1fr)] gap-5.5 pt-3 wide:pt-3.5 ${inSight} ${calm}`}>
            {day !== null && <ForDay day={day} meals={placed.meals} />}
            {hasEnded && <Ended list={list} />}
            {isAllDone && <AllDone list={list} rows={rows} />}
            {!hasEnded && layout.open.length === 0 && !isAllDone && <NothingMissing list={list} />}
            <OpenGroups open={layout.open} inView={inView} isOwnHidden={day !== null} lines={lines} field={field} onAdd={add}>
              {!hasEnded && day === null && <Uncovered list={list} />}
            </OpenGroups>
          </div>
        </div>
        {/* What is seldom needed stands at the end of a phone, and at the side before the basket, which can be long. */}
        <div className="max-wide:contents">
          <ListSide scan={scan} onAdd={add} />
          <div className={`mt-1 max-wide:hidden ${inSight}`}>{options}</div>
          {settled.length > 0 && (
            <div className={`mt-10 wide:mt-8 ${inSight} ${calm}`}>
              <LineGroup title={<BasketTitle />} ids={settled} {...lines} isSettled />
            </div>
          )}
          <div className={`mt-10 wide:hidden ${inSight}`}>{options}</div>
        </div>
      </div>
      <ListBar scan={scan} onNote={goToField} />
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
