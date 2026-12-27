"use client";

import { ChevronRight, Repeat } from "lucide-react";
import { useState } from "react";
import type { StockState } from "@/domain/stock";
import { useI18n } from "@/i18n/client";
import type { PantryFood } from "@/server/pantry";
import { AfterWord, BeforeIcons } from "@/ui/after-word";
import { doubtText, stateOfStock, stockText, withoutBreaks } from "./pantry-data";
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
  onPress: () => void;
};

/** A food and how much of it is there. Its name opens the sheet, and what is not an amount takes one tap. */
export function FoodRow({ food, isNew = false, onOpen, onPress }: FoodRowProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const { taps, unsure, tap } = useStock();
  const said = taps.get(food.id)?.said.state;
  const press = (state: StockState) => {
    onPress();
    tap(food, state);
  };
  const isSimple = food.tracking === "simple";
  const isThere = !isNew && stateOfStock(food) !== "unclear";
  const hasArrow = isSimple || isThere;
  const icons = food.regular && hasArrow ? 2 : food.regular || hasArrow ? 1 : 0;
  const isUnsure = unsure.has(food.id);
  const doubt = said ? null : isUnsure ? t.stock.unconfirmed : isNew ? null : doubtText(food, i18n);
  return (
    <li className="flex flex-wrap items-center">
      <button
        type="button"
        id={rowId(food.id)}
        onClick={onOpen}
        className={`group flex min-h-14 w-32 @max-[15rem]:min-h-11 min-w-0 grow flex-wrap items-center justify-end gap-x-4 py-2 pl-4 text-left -outline-offset-4 hover:bg-quiet wide:pl-5 ${isSimple ? "pr-2" : "pr-4 wide:pr-5"}`}
      >
        <span className="min-w-0 grow basis-24">
          <span className="block text-row font-semibold @max-[20rem]:text-base">
            <span lang="de" className="hyphens-auto">
              <BeforeIcons count={icons}>{food.name}</BeforeIcons>
            </span>
            <AfterWord count={icons}>
              {food.regular && (
                <>
                  <Repeat className="ml-1.5 inline size-4 align-[-0.1em]" aria-hidden="true" />
                  <span className="sr-only">{t.stock.regular}</span>
                </>
              )}
              {hasArrow && <ChevronRight className="ml-1 inline size-4.5 align-[-0.15em] group-hover:text-ink" aria-hidden="true" />}
            </AfterWord>
          </span>
          {isNew && food.fullName && (
            <span lang="de" className="block text-sm text-muted">
              {food.fullName}
            </span>
          )}
          <Doubt text={doubt} />
        </span>
        {!isSimple &&
          (isThere ? (
            <span className="max-w-1/2 shrink-0 text-right font-medium text-muted tabular-nums @max-[15rem]:max-w-full">{withoutBreaks(stockText(food, i18n))}</span>
          ) : (
            <span className="rounded-full bg-quiet px-4 py-2 font-semibold group-hover:bg-line forced-colors:border-2">{t.stock.enter}</span>
          ))}
      </button>
      {isSimple && (
        <div className="ml-auto py-1.5 pr-4 wide:pr-5">
          <StateButtons size="small" food={food.name} state={said ?? food.state} isDoubtful={!said && (food.isDoubtful || isUnsure)} onPress={press} />
        </div>
      )}
    </li>
  );
}

/** Why somebody should look again. Once they have, its room stays, so that the next row does not move under the finger. */
function Doubt({ text }: { text: string | null }) {
  const [last, setLast] = useState(text);
  if (text && text !== last) setLast(text);
  if (text) return <span className="block text-sm text-pretty text-muted">{text}</span>;
  return last && <span aria-hidden="true" data-text={last} className="invisible block text-sm text-pretty before:content-[attr(data-text)]" />;
}
