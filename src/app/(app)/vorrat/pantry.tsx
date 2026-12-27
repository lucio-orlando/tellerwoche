"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFreshPage } from "@/client/use-fresh-page";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { PantryFood } from "@/server/pantry";
import { Button } from "@/ui/button";
import { DoneNote } from "@/ui/done-note";
import { EmptyState } from "@/ui/empty-state";
import { SearchField } from "@/ui/search-field";
import { OwnFoodDialog } from "../rezepte/[id]/pruefen/own-food-dialog";
import { rowId } from "./food-row";
import { FoodSheet, type Opened } from "./food-sheet";
import { Found } from "./found";
import { rowsInSight } from "./in-sight";
import { type Place, stateOfStock, stockText, withAnswers } from "./pantry-data";
import { PantryHeader } from "./pantry-header";
import { ScanBar, ScanTop } from "./scan-link";
import { type Folds, Shelves } from "./shelves";
import { useStock } from "./stock-provider";
import { useLatestStock } from "./use-pantry";

type PantryProps = {
  /** Everything that anything is known about. */
  foods: PantryFood[];
  /** When the server has read them, as an ISO time. */
  readAt: string;
};

/** What is at home, and everything to set it right. */
export function Pantry({ foods: read, readAt }: PantryProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { answers } = useStock();
  const foods = useMemo(() => withAnswers(read, readAt, answers), [read, readAt, answers]);
  // Kept here, so that a search in between closes nothing. With nothing else to see, the unclear foods are open.
  const [open, setOpen] = useState<Folds>(() => ({ unclear: foods.every((food) => ["unclear", "gone"].includes(stateOfStock(food))), gone: false }));
  const [kept, setKept] = useState<ReadonlyMap<string, Place>>(new Map());
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [opened, setOpened] = useState<Opened | null>(null);
  const [ownFood, setOwnFood] = useState<string>();
  const [note, setNote] = useState<string>();
  const keepFocusOn = useFocusAfterSaving(foods, opened !== null);
  useFreshPage();
  useLatestStock(readAt);
  useEffect(() => {
    // Whoever comes from a label of the shop has a food in the hand that belongs here.
    if (location.hash === "#suche") field.current?.focus();
  }, []);
  const search = typed.trim();

  const openFood = (food: PantryFood) => {
    setNote(undefined);
    setOpened({ id: food.id, name: food.name, food });
  };
  const finish = (saved: PantryFood) => {
    setNote(fill(t.stock.now, { food: saved.name, stock: stockText(saved, i18n) }));
    setOpened(null);
    // Whoever has searched for one food often enters the next one.
    keepFocusOn(search ? () => field.current : () => findRow(saved.id));
    setTyped("");
  };
  /** Before it changes, so that no row jumps under the finger. One that is only being added has no place yet. */
  const keep = ({ id }: PantryFood) => {
    const food = foods.find((food) => food.id === id);
    if (food) setKept((before) => (before.has(id) ? before : new Map(before).set(id, stateOfStock(food))));
  };
  // Then the first food comes first.
  const isEmpty = foods.length === 0 && !search;
  return (
    <div className="@container isolate">
      <div className={PAGE}>
        <PantryHeader isScanQuiet={isEmpty}>
          <SearchField ref={field} label={t.stock.search} shortLabel={t.stock.searchShort} value={typed} onChange={setTyped} />
        </PantryHeader>
        <div className={`grow pt-1.5 wide:pt-3 ${rowsInSight}`}>
          {search ? (
            <>
              <Found search={search} foods={foods} onOpen={openFood} onPress={keep} onOwnFood={() => setOwnFood(search)} />
              {/* What was searched for comes first. */}
              <ScanTop isQuiet={false} />
            </>
          ) : (
            <>
              <ScanTop isQuiet={isEmpty} />
              {isEmpty ? (
                <EmptyState title={t.stock.emptyTitle} text={t.stock.emptyText}>
                  <Button onClick={() => field.current?.focus()}>{t.stock.emptyAction}</Button>
                </EmptyState>
              ) : (
                <Shelves
                  foods={foods}
                  kept={kept}
                  open={open}
                  onFold={(fold) => setOpen((before) => ({ ...before, ...fold }))}
                  onOpen={openFood}
                  onPress={keep}
                />
              )}
            </>
          )}
        </div>
        <ScanBar isQuiet={isEmpty} />
      </div>
      <FoodSheet opened={opened} onClose={() => setOpened(null)} onSaved={finish} onPress={keep} />
      <OwnFoodDialog name={ownFood} onClose={() => setOwnFood(undefined)} onCreated={({ id, name }) => setOpened({ id, name })} />
      <DoneNote text={note} onEnd={() => setNote(undefined)} />
    </div>
  );
}

/**
 * Where the bar stays in sight, the page is at least as high as the screen and has nothing below the bar. So it is
 * always at the same place, also while the search finds more or less.
 */
const PAGE =
  "max-wide:@min-[18rem]:screen-high:-mb-6 max-wide:@min-[18rem]:screen-high:flex max-wide:@min-[18rem]:screen-high:flex-col " +
  "max-wide:@min-[18rem]:screen-high:min-h-[calc(100dvh-max(1.5rem,env(safe-area-inset-top))-4rem-env(safe-area-inset-bottom)-var(--notes,0px))]";

/** The row of a food, or the fold that it has moved into. */
function findRow(foodId: string): HTMLElement | null {
  const row = document.getElementById(rowId(foodId));
  const fold = row?.closest("details");
  return fold && !fold.open ? fold.querySelector("summary") : row;
}

/**
 * A row that moves takes the focus with it. Then `find` says who gets it, once the sheet is closed and again
 * when the page has the new stock.
 */
function useFocusAfterSaving(foods: PantryFood[], isOpen: boolean): (find: () => HTMLElement | null) => void {
  const saved = useRef<{ find: () => HTMLElement | null; before: PantryFood[] }>(null);
  useEffect(() => {
    if (isOpen || !saved.current) return;
    // After the sheet has given the focus back to whatever opened it.
    const timer = setTimeout(() => {
      const { find, before } = saved.current!;
      if (document.activeElement === document.body) find()?.focus();
      if (foods !== before) saved.current = null;
    });
    return () => clearTimeout(timer);
  }, [foods, isOpen]);
  return (find) => {
    saved.current = { find, before: foods };
  };
}
