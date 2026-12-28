"use client";

import { Plus } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { askServer } from "@/client/ask-server";
import { patiently } from "@/client/patiently";
import { useI18n } from "@/i18n/client";
import { fill, formatNumber, plural } from "@/i18n/format";
import { LoadingLine } from "@/ui/loading-line";
import { TextField } from "@/ui/text-field";
import type { FoodOption } from "../../food-option";

const PAUSE_MS = 150;
const LIST_CLASS = "absolute inset-x-0 top-22.5 z-10 overflow-hidden rounded-field border-[1.5px] border-outline bg-ground";

type FoodFieldProps = {
  label: string;
  initialQuery: string;
  food: FoodOption | null;
  onChange: (food: FoodOption | null) => void;
  /** Gets what was typed, as the name of a new food. */
  onOwnFood: (name: string) => void;
  error?: string;
};

type Results = { query: string; foods: FoodOption[]; hasFailed?: boolean };

/** Finds a food while typing. Only a choice from the list counts, never the typed text alone. */
export function FoodField({ label, initialQuery, food, onChange, onOwnFood, error }: FoodFieldProps) {
  const { t, locale } = useI18n();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState(initialQuery);
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(0);
  // A food of one's own is chosen from outside, and then stands in the field as well.
  const query = food?.name ?? typed;
  const results = useFoods(isOpen ? query.trim() : "");
  const isShown = isOpen && results !== undefined;
  const foods = isShown ? results.foods : [];
  // The last entry leads to a food of one's own.
  const entries = isShown ? foods.length + 1 : 0;

  const choose = (option: FoodOption) => {
    onChange(option);
    setTyped(option.name);
    setIsOpen(false);
  };
  const choosePlace = (place: number) => {
    const option = foods[place];
    if (option) return choose(option);
    setIsOpen(false);
    onOwnFood(typed.trim());
  };
  const open = () => {
    setIsOpen(true);
    setActive(0);
    // To the top, so that the list has room above the keyboard of a phone.
    if (matchMedia("(pointer: coarse)").matches) box.current?.scrollIntoView({ block: "start" });
  };
  const press = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      event.preventDefault();
      if (!isOpen) return open();
      if (entries > 0) setActive((active + step + entries) % entries);
    } else if (event.key === "Enter" && isShown) {
      event.preventDefault();
      choosePlace(active);
    } else if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      setIsOpen(false);
    }
  };

  const activeId = isShown ? `${id}-${active}` : undefined;
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);
  const kcal = (option: FoodOption) => fill(t.review.foodKcal, { amount: formatNumber(option.per100g.kcal, locale, { maximumFractionDigits: 0 }) });
  return (
    <div ref={box} className="relative scroll-mt-4">
      <TextField
        label={label}
        hint={food ? kcal(food) : t.review.foodHint}
        error={error}
        role="combobox"
        aria-expanded={isShown}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={100}
        value={query}
        onChange={(event) => {
          setTyped(event.target.value);
          if (food) onChange(null);
          setIsOpen(true);
          setActive(0);
        }}
        onFocus={open}
        onBlur={() => setIsOpen(false)}
        onKeyDown={press}
      />
      {isOpen && query.trim() !== "" && results === undefined && (
        <div className={`${LIST_CLASS} animate-late px-3.5 py-3`}>
          <LoadingLine />
        </div>
      )}
      <div className={isShown ? LIST_CLASS : "sr-only"}>
        <p aria-live="polite" className={foods.length > 0 ? "sr-only" : "px-3.5 py-3 text-muted"}>
          {isShown && (results.hasFailed ? t.review.searchFailed : foods.length > 0 ? plural(t.review.results, foods.length, locale) : t.review.noFood)}
        </p>
        <ul id={`${id}-list`} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto">
          {foods.map((option, place) => (
            <Entry key={option.id} id={`${id}-${place}`} isActive={place === active} onChoose={() => choosePlace(place)}>
              <span className="block font-medium">{option.name}</span>
              {option.fullName && (
                <span className="block text-sm text-muted">
                  {option.fullName}
                </span>
              )}
              <span className="block text-sm text-muted">{kcal(option)}</span>
            </Entry>
          ))}
          {isShown && (
            <Entry id={`${id}-${foods.length}`} isActive={active === foods.length} isPinned onChoose={() => choosePlace(foods.length)}>
              <span className="flex min-h-8 items-center gap-2 font-medium text-ink">
                <Plus className="size-5 shrink-0" aria-hidden="true" />
                {t.review.ownFood}
              </span>
            </Entry>
          )}
        </ul>
      </div>
    </div>
  );
}

type EntryProps = {
  id: string;
  isActive: boolean;
  /** Stays in sight below a long list. */
  isPinned?: boolean;
  onChoose: () => void;
  children: ReactNode;
};

function Entry({ id, isActive, isPinned, onChoose, children }: EntryProps) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={isActive}
      // Before the field loses the focus, which would close the list.
      onPointerDown={(event) => event.preventDefault()}
      onClick={onChoose}
      className={`min-h-12 cursor-pointer px-3.5 py-2 hover:bg-quiet aria-selected:bg-quiet ${isPinned ? "sticky bottom-0 border-t border-line bg-ground" : ""}`}
    >
      {children}
    </li>
  );
}

/** The foods for a query. While a new search runs, the last results stay, so that the list does not flicker. */
function useFoods(query: string): Results | undefined {
  const [results, setResults] = useState<Results>();
  useEffect(() => {
    if (!query) return setResults(undefined);
    let isStopped = false;
    const timer = setTimeout(async () => {
      try {
        const response = await patiently(askServer(`/rezepte/lebensmittel?${new URLSearchParams({ q: query })}`));
        if (!response.ok) throw new Error(String(response.status));
        const foods = await response.json();
        if (!isStopped) setResults({ query, foods });
      } catch {
        if (!isStopped) setResults({ query, foods: [], hasFailed: true });
      }
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      isStopped = true;
    };
  }, [query]);
  return results;
}
