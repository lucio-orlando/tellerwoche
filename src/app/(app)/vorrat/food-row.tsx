"use client";

import { ChevronRight, Repeat } from "lucide-react";
import type { StockState } from "@/domain/stock";
import { useI18n } from "@/i18n/client";
import type { PantryFood } from "@/server/pantry";
import { doubtText, stateOfStock, stockText } from "./pantry-data";
import { StateButtons } from "./state-buttons";
import { useStock } from "./stock-provider";

/** Where the focus goes when the row has moved. */
export const rowId = (foodId: string) => `food-${foodId}`;

type FoodRowProps = {
  food: PantryFood;
  /** For a food that nothing is known about, which the row offers to enter. */
  isNew?: boolean;
  onOpen: () => void;
  /** Before a press on "there", "low" or "out" counts. */
  onPress?: () => void;
};

/** A food and how much of it is there. Its name opens the sheet, and what is not an amount takes one tap. */
export function FoodRow({ food, isNew = false, onOpen, onPress }: FoodRowProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { taps, unsure, tap } = useStock();
  const said = taps.get(food.id)?.said.state;
  const press = (state: StockState) => {
    onPress?.();
    tap(food, state);
  };
  const isSimple = food.tracking === "simple";
  const isThere = !isNew && stateOfStock(food) !== "unclear";
  const isUnsure = unsure.has(food.id);
  const doubt = !said && (isUnsure ? t.stock.unconfirmed : !isNew && doubtText(food, i18n));
  return (
    <li className="flex flex-wrap items-center">
      <button
        type="button"
        id={rowId(food.id)}
        onClick={onOpen}
        className="group flex min-h-14 w-32 min-w-0 grow items-center gap-3 px-4 py-2 text-left -outline-offset-4 hover:bg-enamel-soft wide:px-5"
      >
        <span className="min-w-0 grow">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span>
              <span
                lang="de"
                className={`font-semibold hyphens-auto [font-stretch:88%] ${isSimple ? "underline-offset-4 group-hover:underline group-focus-visible:underline" : ""}`}
              >
                {food.name}
              </span>
              {food.regular && (
                <span className="ml-1.5 inline-block align-[-0.15em] text-muted">
                  <Repeat className="size-4" aria-hidden="true" />
                  <span className="sr-only">{t.stock.regular}</span>
                </span>
              )}
            </span>
            {!isSimple && (
              <span className={isThere ? "tabular-nums" : "font-semibold text-enamel"}>{isThere ? stockText(food, i18n) : t.stock.enter}</span>
            )}
          </span>
          {isNew && food.fullName && (
            <span lang="de" className="block text-sm text-muted">
              {food.fullName}
            </span>
          )}
          {doubt && <span className="block text-sm text-pretty text-muted">{doubt}</span>}
        </span>
        {/* Between the name and the three buttons, it would point at them. */}
        {!isSimple && <ChevronRight className="-ml-1 size-5 shrink-0 text-muted" aria-hidden="true" />}
      </button>
      {isSimple && (
        <div className="px-2 py-1.5">
          <StateButtons food={food.name} state={said ?? food.state} isDoubtful={!said && (food.isDoubtful || isUnsure)} onPress={press} />
        </div>
      )}
    </li>
  );
}
