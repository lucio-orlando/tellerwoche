"use client";

import { ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { fill, formatNumber, plural } from "@/i18n/format";
import type { OwnFoodView } from "@/server/own-foods";
import { DoneNote } from "@/ui/done-note";
import { EmptyState } from "@/ui/empty-state";
import { List } from "@/ui/list";
import { SearchField } from "@/ui/search-field";
import { useSections } from "../../sections";
import { findKnown } from "../../vorrat/pantry-data";
import { OwnFoodSheet } from "./own-food-sheet";

/** Everything that the household has typed in, by name. */
export function OwnFoods({ foods }: { foods: OwnFoodView[] }) {
  const { t, locale } = useI18n();
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const [note, setNote] = useState<string>();
  const search = typed.trim();
  const shown = search ? findKnown(foods, search) : foods;
  const finish = (text: string) => {
    setOpened(null);
    setNote(text);
  };
  return (
    <div className="grid max-w-2xl gap-5">
      {foods.length === 0 ? (
        <EmptyState title={t.ownFoods.empty} text={t.ownFoods.emptyText} />
      ) : (
        <>
          <SearchField ref={field} label={t.ownFoods.search} value={typed} onChange={setTyped} />
          <p role="status" className={shown.length > 0 ? "sr-only" : "px-1 text-muted"}>
            {search && (shown.length > 0 ? plural(t.ownFoods.results, shown.length, locale) : fill(t.ownFoods.nothingFound, { search }))}
          </p>
          {shown.length > 0 && (
            <List>
              {shown.map((food) => (
                <FoodRow key={food.id} food={food} onOpen={() => setOpened(food.id)} />
              ))}
            </List>
          )}
        </>
      )}
      <OwnFoodSheet food={foods.find(({ id }) => id === opened) ?? null} onClose={() => setOpened(null)} onDone={finish} />
      <DoneNote text={note} onEnd={() => setNote(undefined)} />
    </div>
  );
}

function FoodRow({ food, onOpen }: { food: OwnFoodView; onOpen: () => void }) {
  const { t, locale } = useI18n();
  const section = useSections().find((one) => one.section === food.section)!.name;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left -outline-offset-4 hover:bg-enamel-soft wide:px-5"
      >
        <span className="min-w-0 grow">
          <span className="block font-semibold">{food.name}</span>
          <span className="block text-sm text-muted tabular-nums">
            {fill(t.review.foodKcal, { amount: formatNumber(food.per100g.kcal, locale) })}, {section}
          </span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />
      </button>
    </li>
  );
}
