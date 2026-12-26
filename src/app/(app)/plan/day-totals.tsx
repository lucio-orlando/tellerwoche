"use client";

import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { Person, PersonTotal, WeekData } from "./week-data";
import { doubtsText, known, nameOf, whole } from "./texts";

/** More than these would hide the meals of the next day. */
const SHOWN = 3;
const NUTRIENTS = ["protein", "fat", "carbs"] as const;

type Row = PersonTotal & { person: Person };

/** What everybody is planned to eat that day, or has eaten if it is over, beside their goals. The viewer comes first. */
export function DayTotals({ totals, week, isPast }: { totals: PersonTotal[]; week: WeekData; isPast: boolean }) {
  const { t, locale } = useI18n();
  const rows = totals
    .flatMap((total) => week.people.filter(({ id }) => id === total.personId).map((person) => ({ ...total, person })))
    .sort((a, b) => Number(b.personId === week.viewerId) - Number(a.personId === week.viewerId));
  const hasNames = week.people.length > 1;
  const list = (some: Row[]) => (
    <dl className="grid gap-3">
      {some.map((row) => (
        <TotalRow key={row.personId} row={row} hasName={hasNames} isPast={isPast} />
      ))}
    </dl>
  );
  // One more is no reason to hide it behind a line that needs as much room.
  const shown = rows.length === SHOWN + 1 ? rows : rows.slice(0, SHOWN);
  const more = rows.slice(shown.length);
  return (
    <div className="grid content-start gap-2 border-t-2 border-ground px-4 pt-2.5 pb-3.5 week:px-2">
      <h3 className="text-sm text-muted">{isPast ? t.week.totalsPast : t.week.totals}</h3>
      {list(shown)}
      {more.length > 0 && (
        <details>
          <summary className="-my-1 flex min-h-11 cursor-pointer items-center font-medium text-enamel">
            {plural(t.week.morePeople, more.length, locale)}
          </summary>
          <div className="pt-1">{list(more)}</div>
        </details>
      )}
    </div>
  );
}

function TotalRow({ row, hasName, isPast }: { row: Row; hasName: boolean; isPast: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const { person, total: { macros, missing }, uncounted, uncertain } = row;
  const { goals } = person;
  const isComplete = missing === 0 && uncounted === 0;
  const amount = (name: "kcal" | (typeof NUTRIENTS)[number]) => {
    const goal = goals?.[name];
    const value = known(macros[name], isComplete, i18n);
    return value && fill(t.goals.amounts[name], { amount: goal ? fill(t.week.ofGoal, { amount: value, goal: whole(goal, i18n) }) : value });
  };
  const doubts = doubtsText({ missing, uncertain, uncounted }, i18n);
  const why = doubts && <span className="block w-full text-sm font-medium">{doubts}</span>;
  // Of some days nothing is known at all.
  if (amount("kcal") === null) {
    return (
      <div>
        <dt className={hasName ? "font-semibold" : "sr-only"}>{nameOf(person, i18n)}</dt>
        <dd>{why}</dd>
      </div>
    );
  }
  // Protein always, and the others for those who have a goal for them.
  const others = NUTRIENTS.filter((name) => name === "protein" || goals?.[name]);
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 week:block">
      <dt className={hasName ? "font-semibold" : "sr-only"}>{nameOf(person, i18n)}</dt>
      <dd className="contents">
        <span className="block tabular-nums [font-stretch:92%]">{amount("kcal")}</span>
        {goals?.kcal && !isPast ? <Bar value={macros.kcal} goal={goals.kcal} /> : null}
        <span className="block w-full text-sm text-muted tabular-nums">{others.flatMap((name) => amount(name) ?? []).join(" · ")}</span>
        {why}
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
      <line x1="0" x2="100%" y1="4" y2="4" strokeWidth="6" strokeLinecap="round" className="stroke-enamel-soft" />
      {value > 0 && <line x1="0" x2={at(value)} y1="4" y2="4" strokeWidth="6" strokeLinecap="round" className="stroke-enamel" />}
      {value > goal && <line x1={at(goal)} x2={at(goal)} y1="0" y2="8" strokeWidth="2" className="stroke-surface" />}
    </svg>
  );
}
