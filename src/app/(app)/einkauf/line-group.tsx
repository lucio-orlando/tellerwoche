"use client";

import { type ReactNode, useId } from "react";
import type { ListMeal } from "@/server/shopping";
import { ListLine } from "./list-line";
import type { Row } from "./rows";
import type { PlacedRow } from "./use-steady-layout";

type LineGroupProps = {
  title: string;
  ids: string[];
  meals: ListMeal[];
  rowOf: (id: string) => PlacedRow;
  isLeaving: (id: string) => boolean;
  onToggle: (row: Row) => void;
  onOpen: (row: Row) => void;
  /** Below what is still missing, and quieter. */
  isSettled?: boolean;
  /** A last line of another kind. */
  children?: ReactNode;
};

/** The lines of one section of the shop. */
export function LineGroup({ title, ids, meals, rowOf, isLeaving, onToggle, onOpen, isSettled, children }: LineGroupProps) {
  const id = useId();
  const isEmptying = !children && ids.every(isLeaving);
  return (
    <section aria-labelledby={id} data-leaving={isEmptying || undefined} data-settled={isSettled || undefined} className="transition-opacity duration-200 data-leaving:opacity-0">
      <h2 id={id} className="mb-1.5 px-1 text-base text-enamel [font-stretch:90%]">
        {title}
      </h2>
      <ul className={`divide-y-2 divide-ground overflow-hidden rounded-card border-2 ${isSettled ? "border-outline/50" : "border-rim bg-surface"}`}>
        {ids.map((rowId) => {
          const { row, asPlaced, isGone } = rowOf(rowId);
          return (
            <ListLine
              key={rowId}
              row={row}
              asPlaced={asPlaced}
              meals={meals.filter((meal) => asPlaced.mealIds.includes(meal.id))}
              isGone={isGone}
              isLeaving={isLeaving(rowId)}
              isSettled={isSettled}
              onToggle={() => onToggle(row)}
              onOpen={() => onOpen(row)}
            />
          );
        })}
        {children && <li>{children}</li>}
      </ul>
    </section>
  );
}
