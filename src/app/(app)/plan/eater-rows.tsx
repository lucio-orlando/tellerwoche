"use client";

import { type ReactNode, useId, useState } from "react";
import { useI18n } from "@/i18n/client";
import { fill, labelled } from "@/i18n/format";
import { checkboxClass } from "@/ui/checkbox";
import { type Steps, Stepper } from "@/ui/stepper";
import { nameOf } from "./texts";
import type { Person } from "./week-data";

export type EaterRow = {
  person: Person;
  isEating: boolean;
  /** What the person gets, such as "1.25 Portionen · 780 kcal". */
  portion?: string;
  steps?: Pick<Steps, "onLess" | "onMore"> & {
    /** Whether more is a little less for the others. */
    isMoreFromOthers: boolean;
  };
  /** Stands there instead of the steps, such as a field for grams. */
  field?: ReactNode;
};

type EaterRowsProps = {
  rows: EaterRow[];
  onToggle?: (personId: string) => void;
  /** Then the question is who has eaten. */
  isPast: boolean;
  /** How the dish is divided, beside the title. */
  aside?: ReactNode;
  /** Stands below them like one more row, such as the guests. */
  children?: ReactNode;
};

/** Who eats, and how much. In a household of one it is only the portion. */
export function EaterRows({ rows, onToggle, isPast, aside, children }: EaterRowsProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  // The portion stands beside the buttons, so somebody who does not see it has to hear what a press has done.
  const [stepped, setStepped] = useState<string>();
  const changed = rows.find(({ person, portion }) => person.id === stepped && portion);
  return (
    <div role="group" aria-labelledby={id}>
      <p role="status" className="sr-only">
        {changed?.portion && labelled(nameOf(changed.person, i18n), changed.portion, i18n.locale)}
      </p>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 @min-[22rem]:-my-1.5">
        <h3 id={id} className="text-sm font-bold text-muted">
          {rows.length === 1 ? t.plan.yours : isPast ? t.plan.whoAte : t.plan.who}
        </h3>
        {aside}
      </div>
      <ul className="divide-y divide-line">
        {rows.map((row) => (
          <Row key={row.person.id} row={row} onToggle={onToggle} onStep={() => setStepped(row.person.id)} />
        ))}
        {children && <li className="flex min-h-14 items-center py-1.5 @min-[17rem]:pl-10">{children}</li>}
      </ul>
    </div>
  );
}

type RowProps = { row: EaterRow; onToggle?: (id: string) => void; onStep: () => void };

function Row({ row: { person, isEating, portion, steps, field }, onToggle, onStep }: RowProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const { name } = person;
  const stepping = (step?: () => void) =>
    step && (() => {
      step();
      onStep();
    });
  return (
    <li className="flex flex-wrap items-center gap-x-3 pb-2 @min-[17rem]:pb-0">
      <label className="flex min-h-14 min-w-0 grow basis-36 cursor-pointer items-center gap-3 py-1.5">
        <input
          type="checkbox"
          checked={isEating}
          disabled={!onToggle}
          onChange={() => onToggle?.(person.id)}
          aria-labelledby={`${id}-name`}
          aria-describedby={portion ? `${id}-portion` : undefined}
          className={checkboxClass}
        />
        <span className="min-w-0">
          <span id={`${id}-name`} className={`block text-row leading-[1.2] font-semibold wrap-anywhere ${isEating ? "" : "text-muted"}`}>
            {nameOf(person, i18n)}
          </span>
          {portion && (
            <span id={`${id}-portion`} className="block text-sm text-balance text-muted tabular-nums">
              {/* No line begins with the dot. */}
              {portion.split(/(\S+ ·)/).map((part, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : part))}
            </span>
          )}
        </span>
      </label>
      {isEating && field}
      {isEating && steps && (
        <div className="ml-auto">
          <Stepper
            less={fill(t.plan.less, { name })}
            more={fill(steps.isMoreFromOthers ? t.plan.moreFromOthers : t.plan.more, { name })}
            onLess={stepping(steps.onLess)}
            onMore={stepping(steps.onMore)}
          />
        </div>
      )}
    </li>
  );
}
