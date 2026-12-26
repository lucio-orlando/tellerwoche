"use client";

import { Check } from "lucide-react";
import { useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { Button } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { SearchField } from "@/ui/search-field";
import { LoadingLine } from "./loading-line";
import { useFoodSearch } from "./use-pantry";

export type PickedFood = { id: string; name: string };

type FoodPickerProps = {
  /** What counts now. */
  chosen: PickedFood | null;
  /** Stands beside `chosen`, until another one is. */
  suggested?: PickedFood | null;
  onChoose: (food: PickedFood) => void;
};

/** One food of all that the household knows: what is chosen, and a search for another one. */
export function FoodPicker({ chosen, suggested, onChoose }: FoodPickerProps) {
  const { t, locale } = useI18n();
  const texts = t.scan.sheet;
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const search = typed.trim();
  const { results, retry } = useFoodSearch(search);
  const isDone = results?.search === search;
  const choose = ({ id, name }: PickedFood) => {
    onChoose({ id, name });
    setTyped("");
  };
  const offered = [chosen, suggested?.id === chosen?.id ? null : suggested].filter((food) => food != null);
  return (
    <div className="grid gap-3">
      {offered.map((food) => (
        <Choice
          key={food.id}
          food={food}
          note={food.id === suggested?.id ? texts.suggestion : texts.chosen}
          isChosen={food.id === chosen?.id}
          onChoose={() => choose(food)}
        />
      ))}
      <SearchField ref={field} label={offered.length > 0 ? texts.searchOther : texts.search} value={typed} onChange={setTyped} />
      <p role="status" className="sr-only">
        {isDone && results.foods && results.foods.length > 0 && plural(t.stock.results, results.foods.length, locale)}
      </p>
      {search && !isDone && !results && <LoadingLine />}
      {results?.foods && results.foods.length > 0 && (
        <ul className="divide-y-2 divide-ground overflow-hidden rounded-control border-2 border-outline">
          {results.foods.map((food) => (
            <li key={food.id}>
              <button
                type="button"
                lang="de"
                onClick={() => choose(food)}
                className="min-h-12 w-full px-3 py-2 text-left font-medium -outline-offset-4 hover:bg-enamel-soft"
              >
                {food.name}
                {food.fullName && <span className="block text-sm font-normal text-muted">{food.fullName}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {isDone && results.foods?.length === 0 && (
        <p role="status" className="text-muted">
          {fill(texts.nothingFound, { search })}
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
    </div>
  );
}

type ChoiceProps = { food: PickedFood; note: string; isChosen: boolean; onChoose: () => void };

function Choice({ food, note, isChosen, onChoose }: ChoiceProps) {
  return (
    <button
      type="button"
      aria-pressed={isChosen}
      onClick={onChoose}
      className="group flex min-h-14 w-full items-center gap-3 rounded-control border-2 border-outline px-3 py-2 text-left hover:bg-enamel-soft aria-pressed:border-enamel aria-pressed:bg-enamel-soft"
    >
      <span className="grid size-6 shrink-0 place-items-center rounded-full border-2 border-outline text-on-enamel group-aria-pressed:border-enamel group-aria-pressed:bg-enamel">
        {isChosen && <Check className="size-4" strokeWidth={3} aria-hidden="true" />}
      </span>
      <span className="min-w-0 grow">
        <span lang="de" className="block text-lg font-semibold">
          {food.name}
        </span>
        <span className="block text-sm text-muted">{note}</span>
      </span>
    </button>
  );
}
