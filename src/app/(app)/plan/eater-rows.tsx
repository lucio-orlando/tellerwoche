"use client";

import { type ReactNode, useId } from "react";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { type Steps, Stepper } from "@/ui/stepper";
import { nameOf } from "./texts";
import type { Person } from "./week-data";

export type EaterRow = {
  person: Person;
  isEating: boolean;
  /** What the person gets, such as "1¼ Portionen · 780 kcal". */
  portion?: string;
  steps?: Pick<Steps, "onLess" | "onMore">;
  /** Stands there instead of the steps, such as a field for grams. */
  field?: ReactNode;
};

/** Who eats, and how much. In a household of one it is only the portion. */
export function EaterRows({ rows, onToggle }: { rows: EaterRow[]; onToggle?: (personId: string) => void }) {
  const { t } = useI18n();
  return (
    <fieldset>
      <legend className="mb-1 font-semibold">{rows.length > 1 ? t.plan.who : t.plan.yours}</legend>
      <ul className="divide-y-2 divide-ground">
        {rows.map((row) => (
          <Row key={row.person.id} row={row} onToggle={onToggle} />
        ))}
      </ul>
    </fieldset>
  );
}

function Row({ row: { person, isEating, portion, steps, field }, onToggle }: { row: EaterRow; onToggle?: (id: string) => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const id = useId();
  const { name } = person;
  return (
    <li className="flex items-center gap-3">
      <label className="flex min-h-14 min-w-0 grow cursor-pointer items-center gap-3 py-2">
        <input
          type="checkbox"
          checked={isEating}
          disabled={!onToggle}
          onChange={() => onToggle?.(person.id)}
          aria-labelledby={`${id}-name`}
          aria-describedby={portion ? `${id}-portion` : undefined}
          className="size-6 shrink-0 accent-enamel"
        />
        <span className="min-w-0">
          <span id={`${id}-name`} className={`block font-semibold ${isEating ? "" : "text-muted"}`}>
            {nameOf(person, i18n)}
          </span>
          {portion && (
            <span id={`${id}-portion`} className="block text-sm text-muted tabular-nums">
              {portion}
            </span>
          )}
        </span>
      </label>
      {isEating && field}
      {isEating && steps && <Stepper less={fill(t.plan.less, { name })} more={fill(t.plan.more, { name })} {...steps} />}
    </li>
  );
}
