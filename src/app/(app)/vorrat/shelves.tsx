"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import type { Section } from "@/domain/food";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { PantryFood } from "@/server/pantry";
import { List } from "@/ui/list";
import { ListHeading } from "@/ui/list-heading";
import { useSections } from "../sections";
import { FoodRow } from "./food-row";
import { arrange, type Group, type Place } from "./pantry-data";
import { endOfFirst } from "./shelf-columns";

/** Which of the lists below the others are open. */
export type Folds = { unclear: boolean; gone: boolean };

type ShelvesProps = {
  foods: PantryFood[];
  /** Where those stay that somebody has changed since the page was opened. */
  kept: ReadonlyMap<string, Place>;
  open: Folds;
  onFold: (fold: Partial<Folds>) => void;
  onOpen: (food: PantryFood) => void;
  /** Before a press on "there", "low" or "out" counts. */
  onPress: (food: PantryFood) => void;
};

/** What runs out, and then everything by section, in the order of the shop. What is gone, or what nobody can tell, can be folded away. */
export function Shelves({ foods, kept, open, onFold, onOpen, onPress }: ShelvesProps) {
  const { t } = useI18n();
  const sections = useSections();
  const order = sections.map(({ section }) => section);
  const { low, groups, unclear, gone } = arrange(foods, order, kept);
  const isInFirst = useColumns(low.length, groups, order);
  const row = (food: PantryFood) => <FoodRow key={food.id} food={food} onOpen={() => onOpen(food)} onPress={() => onPress(food)} />;
  const shelfOf = ({ section, foods }: Group) => (
    <Shelf key={section} title={sections.find((one) => one.section === section)!.name}>
      {foods.map(row)}
    </Shelf>
  );
  return (
    <div className="grid gap-6">
      {low.length + groups.length === 0 ? (
        <p className="text-muted">{t.stock.nothingLeft}</p>
      ) : (
        <div className={COLUMNS}>
          <div className={COLUMN}>
            {low.length > 0 && <Shelf title={t.stock.low}>{low.map(row)}</Shelf>}
            {groups.filter(isInFirst).map(shelfOf)}
          </div>
          <div className={COLUMN}>{groups.filter((group) => !isInFirst(group)).map(shelfOf)}</div>
        </div>
      )}
      <div className={COLUMNS}>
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
    </div>
  );
}

const COLUMNS = "grid grid-cols-[minmax(0,1fr)] items-start gap-x-[clamp(2rem,5vw,4rem)] gap-y-6 wide:grid-cols-2";
const COLUMN = "grid grid-cols-[minmax(0,1fr)] gap-6 empty:hidden";

/**
 * Which sections stand in the first of the two columns of a wide screen. That is settled once: if they were balanced
 * again with every change, a whole section could jump to the other side.
 */
function useColumns(low: number, groups: Group[], order: Section[]): (group: Group) => boolean {
  const [end, setEnd] = useState(() => endOfFirst(low, groups));
  if (end === null && groups.length > 0) setEnd(endOfFirst(low, groups));
  return ({ section }) => end !== null && order.indexOf(section) <= order.indexOf(end);
}

export function Shelf({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <ListHeading id={id}>{title}</ListHeading>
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
        className="-mx-2 flex min-h-13 cursor-pointer list-none items-center gap-2 rounded-field px-2 text-row font-semibold hover:bg-quiet [&::-webkit-details-marker]:hidden"
      >
        {title}
        <ChevronDown className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      {text && <p className="mb-2 text-pretty text-muted">{text}</p>}
      <List>{children}</List>
    </details>
  );
}
