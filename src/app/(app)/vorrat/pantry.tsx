"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { useFreshPage } from "@/client/use-fresh-page";
import { type I18n, useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { PantryFood } from "@/server/pantry";
import { Button } from "@/ui/button";
import { DoneNote } from "@/ui/done-note";
import { EmptyState } from "@/ui/empty-state";
import { FormMessage } from "@/ui/form-message";
import { List } from "@/ui/list";
import { SearchField } from "@/ui/search-field";
import { OwnFoodDialog } from "../rezepte/[id]/pruefen/own-food-dialog";
import { useSections } from "../sections";
import { FoodRow, rowId } from "./food-row";
import { FoodSheet, type Opened } from "./food-sheet";
import { LoadingLine } from "./loading-line";
import { arrange, findKnown, type Place, stateOfStock, stockText, withAnswers } from "./pantry-data";
import { useStock } from "./stock-provider";
import { useFoodSearch, useLatestStock } from "./use-pantry";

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
  const [open, setOpen] = useState<Folds>(() => ({ unclear: foods.every((food) => stateOfStock(food) !== "there"), gone: false }));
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
  return (
    <div className="@container">
      <div className="top-0 z-10 -mx-4 mb-5 bg-ground px-4 pt-safe-2 pb-2 @min-[15rem]:screen-high:sticky wide:mx-0 wide:max-w-md wide:px-0">
        <SearchField ref={field} label={t.stock.search} value={typed} onChange={setTyped} />
      </div>
      {search ? (
        <Found search={search} foods={foods} onOpen={openFood} onOwnFood={() => setOwnFood(search)} />
      ) : foods.length > 0 ? (
        <Shelves foods={foods} open={open} onFold={(fold) => setOpen((before) => ({ ...before, ...fold }))} onOpen={openFood} />
      ) : (
        <EmptyState title={t.stock.emptyTitle} text={t.stock.emptyText}>
          <Button onClick={() => field.current?.focus()}>{t.stock.emptyAction}</Button>
        </EmptyState>
      )}
      <FoodSheet opened={opened} onClose={() => setOpened(null)} onSaved={finish} />
      <OwnFoodDialog name={ownFood} onClose={() => setOwnFood(undefined)} onCreated={({ id, name }) => setOpened({ id, name })} />
      <DoneNote text={note} onEnd={() => setNote(undefined)} />
    </div>
  );
}

/** Which of the lists below the others are open. */
type Folds = { unclear: boolean; gone: boolean };
type ShelvesProps = { foods: PantryFood[]; open: Folds; onFold: (fold: Partial<Folds>) => void; onOpen: (food: PantryFood) => void };

/** Everything by section, in the order of the shop. What is gone, or what nobody can tell, can be folded away. */
function Shelves({ foods, open, onFold, onOpen }: ShelvesProps) {
  const { t } = useI18n();
  const sections = useSections();
  const [kept, setKept] = useState<ReadonlyMap<string, Place>>(new Map());
  const { groups, unclear, gone } = arrange(foods, sections.map(({ section }) => section), kept);
  const row = (food: PantryFood) => (
    <FoodRow
      key={food.id}
      food={food}
      onOpen={() => onOpen(food)}
      onPress={() => setKept((before) => (before.has(food.id) ? before : new Map(before).set(food.id, stateOfStock(food))))}
    />
  );
  return (
    <div className="grid gap-6">
      {groups.length === 0 && <p className="px-1 text-muted">{t.stock.nothingLeft}</p>}
      <div className="gap-6 *:mb-6 *:break-inside-avoid *:last:mb-0 wide:columns-2">
        {groups.map((group) => (
          <Shelf key={group.section} title={sections.find(({ section }) => section === group.section)!.name}>
            {group.foods.map(row)}
          </Shelf>
        ))}
      </div>
      {unclear.length > 0 && (
        <Fold
          title={fill(t.stock.unclear, { count: unclear.length })}
          text={t.stock.unclearText}
          isOpen={open.unclear}
          onToggle={(isOpen) => onFold({ unclear: isOpen })}
        >
          {unclear.map(row)}
        </Fold>
      )}
      {gone.length > 0 && (
        <Fold title={fill(t.stock.gone, { count: gone.length })} isOpen={open.gone} onToggle={(isOpen) => onFold({ gone: isOpen })}>
          {gone.map(row)}
        </Fold>
      )}
    </div>
  );
}

function Shelf({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-2 px-1 text-base">
        {title}
      </h2>
      <List>{children}</List>
    </section>
  );
}

type FoldProps = { title: string; text?: string; isOpen: boolean; onToggle: (isOpen: boolean) => void; children: ReactNode };

function Fold({ title, text, isOpen, onToggle, children }: FoldProps) {
  return (
    <details open={isOpen} onToggle={(event) => onToggle(event.currentTarget.open)} className="group">
      <summary
        // The toggle event comes a moment later, when a search may have taken the place of the list already.
        onClick={(event) => {
          event.preventDefault();
          onToggle(!isOpen);
        }}
        className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control px-1 font-semibold [&::-webkit-details-marker]:hidden"
      >
        <ChevronDown className="size-5 shrink-0 -rotate-90 text-enamel transition-transform group-open:rotate-0" aria-hidden="true" />
        {title}
      </summary>
      {text && <p className="mb-3 px-1 text-muted">{text}</p>}
      <div className="mt-1 wide:max-w-[calc(50%-0.75rem)]">
        <List>{children}</List>
      </div>
    </details>
  );
}

type FoundProps = { search: string; foods: PantryFood[]; onOpen: (food: PantryFood) => void; onOwnFood: () => void };

/** What is known comes at once, and everything that could be added as soon as the server has answered. */
function Found({ search, foods, onOpen, onOwnFood }: FoundProps) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const { results, retry } = useFoodSearch(search);
  // As it was when the search began, or a food that is added would move from one list to the other.
  const [before] = useState(() => new Set(foods.map(({ id }) => id)));
  const now = new Map(foods.map((food) => [food.id, food]));
  const found = results?.foods ?? [];
  const matches = findKnown(foods, search).filter(({ id }) => before.has(id));
  const alsoKnown = found.filter(({ id }) => before.has(id) && !matches.some((match) => match.id === id));
  const inPantry = [...matches, ...alsoKnown.flatMap(({ id }) => now.get(id) ?? [])];
  const others = found.filter(({ id }) => !before.has(id));
  const isDone = results?.search === search;
  const count = inPantry.length + others.length;
  return (
    <div className="grid gap-6 wide:max-w-2xl">
      <p role="status" className="sr-only">
        {isDone && count > 0 && plural(t.stock.results, count, locale)}
      </p>
      {inPantry.length > 0 && (
        <Shelf title={t.stock.found}>
          {inPantry.map((food) => (
            <FoodRow key={food.id} food={food} onOpen={() => onOpen(food)} />
          ))}
        </Shelf>
      )}
      {!isDone && <LoadingLine />}
      {others.length > 0 && (
        <Shelf title={t.stock.addable}>
          {others.map((food) => (
            <FoodRow key={food.id} food={now.get(food.id) ?? food} isNew={!now.has(food.id)} onOpen={() => onOpen(food)} />
          ))}
        </Shelf>
      )}
      {isDone && results.foods && count === 0 && (
        <p role="status" className="px-1 text-muted">
          {fill(t.stock.nothingFound, { search })}
        </p>
      )}
      {isDone && !results.foods && (
        <div className="grid justify-items-start gap-3">
          <FormMessage tone="error">{t.stock.searchFailed}</FormMessage>
          <Button variant="secondary" onClick={retry}>
            {t.plan.tryAgain}
          </Button>
        </div>
      )}
      {isDone && results.foods && (
        <div>
          <Button variant="secondary" onClick={onOwnFood}>
            {t.ownFood.title}
          </Button>
        </div>
      )}
    </div>
  );
}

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
