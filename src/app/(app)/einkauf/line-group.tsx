"use client";

import { type ReactNode, useId } from "react";
import { List } from "@/ui/list";
import { ListHeading } from "@/ui/list-heading";
import { ListLine } from "./list-line";
import type { TagLook } from "./row-days";
import type { Row } from "./rows";
import type { PlacedRow } from "./use-steady-layout";

export type LinesProps = {
  rowOf: (id: string) => PlacedRow;
  daysOf: (row: Row) => string[];
  isLeaving: (id: string) => boolean;
  tags: TagLook;
  onToggle: (row: Row) => void;
  onOpen: (row: Row) => void;
};

type LineGroupProps = LinesProps & {
  title: ReactNode;
  ids: string[];
  /** Below what is still missing, and quieter. */
  isSettled?: boolean;
  /** A last line of another kind. */
  children?: ReactNode;
};

/** The lines of one section of the shop. */
export function LineGroup({ title, ids, rowOf, daysOf, isLeaving, tags, onToggle, onOpen, isSettled, children }: LineGroupProps) {
  const id = useId();
  const isEmptying = !children && ids.every(isLeaving);
  return (
    <section aria-labelledby={id} data-leaving={isEmptying || undefined} data-settled={isSettled || undefined} className="transition-opacity duration-200 data-leaving:opacity-0">
      <ListHeading id={id}>{title}</ListHeading>
      <List>
        {ids.map((rowId) => {
          const { row, asPlaced, isGone } = rowOf(rowId);
          return (
            <ListLine
              key={rowId}
              row={row}
              asPlaced={asPlaced}
              days={daysOf(asPlaced)}
              tags={tags}
              isGone={isGone}
              isLeaving={isLeaving(rowId)}
              isSettled={isSettled}
              onToggle={() => onToggle(row)}
              onOpen={() => onOpen(row)}
            />
          );
        })}
        {children}
      </List>
    </section>
  );
}
