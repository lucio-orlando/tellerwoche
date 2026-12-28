"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { PantryFood } from "@/server/pantry";
import { Button } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { LoadingLine } from "@/ui/loading-line";
import { FoodRow } from "./food-row";
import { findKnown } from "./pantry-data";
import { Shelf } from "./shelves";
import { useFoodSearch } from "./use-pantry";

type FoundProps = {
  search: string;
  foods: PantryFood[];
  onOpen: (food: PantryFood) => void;
  /** Before a press on "there", "low" or "out" counts. */
  onPress: (food: PantryFood) => void;
  onOwnFood: () => void;
};

/** What is known comes at once, and everything that could be added as soon as the server has answered. */
export function Found({ search, foods, onOpen, onPress, onOwnFood }: FoundProps) {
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
            <FoodRow key={food.id} food={food} onOpen={() => onOpen(food)} onPress={() => onPress(food)} />
          ))}
        </Shelf>
      )}
      {!isDone && <LoadingLine />}
      {others.length > 0 && (
        <Shelf title={t.stock.addable}>
          {others.map((food) => (
            <FoodRow
              key={food.id}
              food={now.get(food.id) ?? food}
              isNew={!now.has(food.id)}
              onOpen={() => onOpen(food)}
              onPress={() => onPress(food)}
            />
          ))}
        </Shelf>
      )}
      {isDone && results.foods && count === 0 && (
        <p role="status" className="text-muted">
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
