"use client";

import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import { Meter } from "@/ui/meter";
import { doubtsOfDay, doubtsText, energyText, nameOf, nutrientText, otherNutrientsText } from "./texts";
import type { Person, PersonTotal, WeekData } from "./week-data";

/** More than these would push the next day too far down. */
const SHOWN = 3;

type Row = PersonTotal & { person: Person };
type DayTotalsProps = { totals: PersonTotal[]; week: WeekData; date: string };

/**
 * What everybody is planned to eat that day, or has eaten if it is over, beside their goals. The viewer comes first.
 * Why numbers are too low stands once below all of them. Where a day is wide enough it is a table, with the units above.
 * Otherwise everything is below each other, and in the columns only the viewer gets more than the energy, except today.
 */
export function DayTotals({ totals, week, date }: DayTotalsProps) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const isPast = date < week.today;
  const rows = totals
    .flatMap((total) => week.people.filter(({ id }) => id === total.personId).map((person) => ({ ...total, person })))
    .sort((a, b) => Number(b.personId === week.viewerId) - Number(a.personId === week.viewerId));
  const hasNames = week.people.length > 1;
  const columns = hasNames ? "@min-[17rem]:grid-cols-[auto_1fr_1fr]" : "@min-[17rem]:grid-cols-2";
  const table = (some: Row[], head?: ReactNode) => (
    <div className={`grid gap-x-3.5 gap-y-1.5 @min-[17rem]:gap-y-0.5 ${columns}`}>
      {head}
      <dl className="col-span-full grid grid-cols-subgrid gap-y-2.5 @min-[17rem]:gap-y-1.5">
        {some.map((row) => (
          <TotalRow key={row.personId} row={row} hasName={hasNames} hasAll={date === week.today || row.personId === week.viewerId} />
        ))}
      </dl>
    </div>
  );
  // One more is no reason to hide it behind a line that needs as much room.
  const shown = rows.length === SHOWN + 1 ? rows : rows.slice(0, SHOWN);
  const more = rows.slice(shown.length);
  const heading = isPast ? t.week.totalsPast : t.week.totals;
  const doubts = doubtsOfDay(rows, i18n);
  return (
    <div className="mt-auto grid gap-2 pt-2 text-sm leading-tight font-medium week:mt-3 week:pt-3">
      {table(
        shown,
        <>
          <h3 className={`text-tag font-medium ${isPast ? "" : "@min-[17rem]:sr-only"} ${hasNames ? "" : "col-span-full"}`}>
            <span className="@min-[17rem]:hidden">{fill(t.goals.amounts.kcal, { amount: `${heading},` })}</span>
            <span className="@max-[17rem]:hidden">{heading}</span>
          </h3>
          <span aria-hidden="true" className={`text-tag @max-[17rem]:hidden ${hasNames ? "col-start-2" : "col-start-1"}`}>{t.nutrition.kcal}</span>
          <span aria-hidden="true" className="text-tag @max-[17rem]:hidden">{t.nutrition.protein}</span>
        </>,
      )}
      {more.length > 0 && (
        <details className="group">
          <summary className="-my-1 flex min-h-11 cursor-pointer items-center gap-1 rounded-tag font-semibold underline underline-offset-4">
            {plural(t.week.morePeople, more.length, locale)}
            <ChevronDown className="size-5 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="pt-1">{table(more)}</div>
        </details>
      )}
      {doubts && <p>{doubts}</p>}
    </div>
  );
}

function TotalRow({ row, hasName, hasAll }: { row: Row; hasName: boolean; hasAll: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const { person, total: { macros, missing }, uncounted, uncertain } = row;
  const { goals } = person;
  const energy = energyText(row, goals, i18n);
  const protein = nutrientText(row, "protein", goals, i18n);
  const others = otherNutrientsText(row, goals, i18n);
  const second = hasName ? "@min-[17rem]:col-start-2" : "";
  return (
    <div className="col-span-full grid grid-cols-subgrid gap-y-1">
      <dt className={hasName ? "font-bold" : "sr-only"}>{nameOf(person, i18n)}</dt>
      {energy === null ? (
        <dd className={`@min-[17rem]:col-end-[-1] ${second}`}>{doubtsText({ missing, uncertain, uncounted }, i18n)}</dd>
      ) : (
        <>
          <Amount text={energy} heard={fill(t.goals.amounts.kcal, { amount: energy })} value={macros.kcal} goal={goals?.kcal} />
          {protein && (
            <Amount
              text={fill(t.nutrition.grams, { amount: protein })}
              // Here nothing above says what it is, and the line beneath how much of the goal.
              textBelow={fill(t.goals.amounts.protein, { amount: nutrientText(row, "protein", null, i18n)! })}
              heard={fill(t.goals.amounts.protein, { amount: protein })}
              value={macros.protein}
              goal={goals?.protein}
              className={hasAll ? "" : "week:hidden"}
            />
          )}
          {others && <dd className={`tabular-nums @min-[17rem]:col-end-[-1] ${second} ${hasAll ? "" : "week:hidden"}`}>{others}</dd>}
        </>
      )}
    </div>
  );
}

type AmountProps = {
  /** In the table, below a heading. */
  text: string;
  /** Without the table, if it is another one there. */
  textBelow?: string;
  /** With the unit, for those who do not see the heading. */
  heard: string;
  value: number;
  goal: number | null | undefined;
  className?: string;
};

/** With how much of the goal it is. Without a goal it is only the number. */
function Amount({ text, textBelow, heard, value, goal, className = "" }: AmountProps) {
  return (
    <dd className={`min-w-0 tabular-nums ${className}`}>
      <span aria-hidden="true" className={textBelow ? "@max-[17rem]:hidden" : ""}>{text} </span>
      {textBelow && <span aria-hidden="true" className="@min-[17rem]:hidden">{textBelow} </span>}
      <span className="sr-only">{heard}</span>
      {goal ? <span className="mt-0.5 block"><Meter share={value / goal} /></span> : null}
    </dd>
  );
}
