"use client";

import { ChevronDown } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { Person, PersonTotal, WeekData } from "./week-data";
import { doubtsOfDay, doubtsText, energyText, nameOf, nutrientsText } from "./texts";

/** More than these would hide the meals of the next day. */
const SHOWN = 3;

type Row = PersonTotal & { person: Person };

/**
 * What everybody is planned to eat that day, or has eaten if it is over, beside their goals. The viewer comes first.
 * Why numbers are too low stands once below all of them. In the narrow columns, the unit stands in the heading, and
 * only the viewer gets more than the energy.
 */
export function DayTotals({ totals, week, isPast }: { totals: PersonTotal[]; week: WeekData; isPast: boolean }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const rows = totals
    .flatMap((total) => week.people.filter(({ id }) => id === total.personId).map((person) => ({ ...total, person })))
    .sort((a, b) => Number(b.personId === week.viewerId) - Number(a.personId === week.viewerId));
  const hasNames = week.people.length > 1;
  const list = (some: Row[]) => (
    <dl className="grid gap-3">
      {some.map((row) => (
        <TotalRow key={row.personId} row={row} hasName={hasNames} isPast={isPast} isViewer={row.personId === week.viewerId} />
      ))}
    </dl>
  );
  // One more is no reason to hide it behind a line that needs as much room.
  const shown = rows.length === SHOWN + 1 ? rows : rows.slice(0, SHOWN);
  const more = rows.slice(shown.length);
  const heading = isPast ? t.week.totalsPast : t.week.totals;
  const doubts = doubtsOfDay(rows, i18n);
  return (
    <div className="grid content-start gap-2 border-t-2 border-line px-4 pt-2.5 pb-3.5 week:px-2">
      <h3 className="text-sm text-muted">
        <span className="week:hidden">{heading}</span>
        <span className="hidden week:inline">{fill(t.goals.amounts.kcal, { amount: `${heading},` })}</span>
      </h3>
      {list(shown)}
      {more.length > 0 && (
        <details className="group">
          <summary className="-my-1 flex min-h-11 cursor-pointer items-center gap-1 font-medium text-ink underline underline-offset-4">
            {plural(t.week.morePeople, more.length, locale)}
            <ChevronDown className="size-5 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="pt-1">{list(more)}</div>
        </details>
      )}
      {doubts && <p className="text-sm text-muted">{doubts}</p>}
    </div>
  );
}

function TotalRow({ row, hasName, isPast, isViewer }: { row: Row; hasName: boolean; isPast: boolean; isViewer: boolean }) {
  const i18n = useI18n();
  const { person, total: { macros, missing }, uncounted, uncertain } = row;
  const { goals } = person;
  const name = <dt className={hasName ? "font-semibold" : "sr-only"}>{nameOf(person, i18n)}</dt>;
  const energy = energyText(row, goals, i18n);
  if (energy === null) {
    return (
      <div>
        {name}
        <dd className="text-sm text-muted">{doubtsText({ missing, uncertain, uncounted }, i18n)}</dd>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 week:gap-x-1.5">
      {name}
      <dd className="contents">
        <span className="tabular-nums week:hidden">{fill(i18n.t.goals.amounts.kcal, { amount: energy })}</span>
        <span className="hidden text-sm tabular-nums week:inline">{energy}</span>
        {goals?.kcal && !isPast ? <Bar value={macros.kcal} goal={goals.kcal} /> : null}
        {/* A space, so that nothing reads the end of one number and the start of the next as a single one. */}{" "}
        <span className={`block w-full text-sm text-muted tabular-nums ${isViewer ? "" : "week:hidden"}`}>{nutrientsText(row, goals, i18n)}</span>
      </dd>
    </div>
  );
}

/** How far the plan reaches, with a mark at the goal. It has one colour, as more is neither good nor bad. */
function Bar({ value, goal }: { value: number; goal: number }) {
  const end = Math.max(value, goal);
  const at = (amount: number) => `${(amount / end) * 100}%`;
  return (
    <svg className="my-1 h-2 w-full overflow-visible px-[3px]" aria-hidden="true">
      <line x1="0" x2="100%" y1="4" y2="4" strokeWidth="6" strokeLinecap="round" className="stroke-line" />
      {value > 0 && <line x1="0" x2={at(value)} y1="4" y2="4" strokeWidth="6" strokeLinecap="round" className="stroke-ink" />}
      {value > goal && <line x1={at(goal)} x2={at(goal)} y1="0" y2="8" strokeWidth="2" className="stroke-ground" />}
    </svg>
  );
}
