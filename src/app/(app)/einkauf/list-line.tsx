"use client";

import { Check, CircleHelp, Ellipsis, House } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { fill, plural } from "@/i18n/format";
import type { ListItem, ListMeal } from "@/server/shopping";
import type { Row } from "./rows";
import { amountText, mayBeThere, plannedText, reasonText, settledText, whatForOf, type WhatFor } from "./texts";

type ListLineProps = {
  row: Row;
  /** What it was when the lines last moved. Its texts stay until the next time, and with them the height. */
  asPlaced: Row;
  meals: ListMeal[];
  isGone: boolean;
  isLeaving: boolean;
  isSettled?: boolean;
  onToggle: () => void;
  onOpen: () => void;
};

/** One tap anywhere on the line ticks it, and one on the amount opens everything else. With large text, the amount stands below. */
export function ListLine({ row, asPlaced, meals, isGone, isLeaving, isSettled, onToggle, onOpen }: ListLineProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const isTicked = row.state !== "needed";
  const booked = row.grams === null ? null : amountText(row.grams, row.portions, i18n);
  // Not on a surface of its own, as a tick does not book it.
  const planned = booked || isSettled ? null : plannedText(asPlaced, i18n);
  const amount = booked ?? planned;
  const whatFor = isSettled ? null : whatForOf(row, meals, i18n);
  const note = isSettled ? settledText(row, i18n) : reasonText(asPlaced, i18n);
  return (
    <li
      data-line={row.id}
      data-leaving={isLeaving || undefined}
      inert={isGone}
      className="grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-200 ease-out data-leaving:grid-rows-[0fr] data-leaving:opacity-0"
    >
      <div className={`flex min-h-0 flex-wrap items-stretch overflow-hidden ${isGone ? "opacity-50" : ""}`}>
        <button
          type="button"
          role="checkbox"
          aria-checked={isTicked}
          onClick={onToggle}
          className="flex min-h-16 min-w-0 grow basis-40 items-center gap-3.5 py-2.5 pr-1 pl-3.5 text-left -outline-offset-4 active:bg-enamel-soft"
        >
          <TickMark state={row.state} />
          <span className="min-w-0 grow">
            <span lang={row.origin === "plan" ? "de" : undefined} className={`block leading-6 font-semibold ${isSettled ? "" : "text-lg [font-stretch:88%]"} ${isTicked ? "text-muted line-through decoration-2" : ""}`}>
              {row.text}
              {row.isExtra && <span className="ml-2 inline-block rounded-full bg-enamel-soft px-2.5 align-middle text-sm font-semibold text-enamel no-underline [font-stretch:100%]">{t.shopping.extra}</span>}
            </span>
            {whatFor ? <ForMeals {...whatFor} /> : note && <span className="block text-sm text-muted">{note}</span>}
            {!isSettled && asPlaced.atHome && mayBeThere(asPlaced.atHome) && (
              <span className="flex items-center gap-1 text-sm text-muted">
                <CircleHelp className="size-4 shrink-0 @max-[15rem]:hidden" aria-hidden="true" />
                {t.shopping.doubt}
              </span>
            )}
          </span>
        </button>
        <button
          type="button"
          onClick={onOpen}
          aria-label={amount ? fill(t.shopping.details, { amount, name: row.text }) : fill(t.shopping.more, { name: row.text })}
          className="group ml-auto flex min-h-12 min-w-14 shrink-0 items-center justify-end py-2 pr-2.5 pl-1 -outline-offset-4"
        >
          {planned && <span className="max-w-30 px-3 text-center leading-5 text-muted tabular-nums [font-stretch:88%] @max-[20rem]:w-min @max-[20rem]:wrap-normal">{planned}</span>}
          {booked && (
            <span className={`grid min-h-11 max-w-30 place-items-center rounded-control px-3 text-center leading-5 font-semibold tabular-nums [font-stretch:88%] ${isTicked ? "text-muted" : "bg-ground group-active:bg-enamel-soft"}`}>
              {booked}
            </span>
          )}
          {!amount && <Ellipsis className="mr-2 size-6 text-muted" aria-hidden="true" />}
        </button>
      </div>
    </li>
  );
}

/**
 * The first meal in one line. The day comes first, so that it is still there if the title is cut off. The sheet has all
 * of it. With large text, little would be left of a line, so there it goes on in the next one.
 */
function ForMeals({ day, fullDay, title, more }: WhatFor) {
  const { t, locale } = useI18n();
  return (
    <span className="flex gap-x-1 text-sm text-muted @max-[15rem]:block">
      {title === null ? (
        <span suppressHydrationWarning className="first-letter:uppercase @max-[15rem]:inline-block">
          {fullDay}
        </span>
      ) : (
        <>
          <span suppressHydrationWarning className="sr-only">
            {fullDay},
          </span>
          <span aria-hidden="true" suppressHydrationWarning className="shrink-0 first-letter:uppercase @max-[15rem]:inline-block">
            {day} ·
          </span>{" "}
          <span lang="de" className="min-w-0 truncate @max-[15rem]:whitespace-normal">
            {title}
          </span>
        </>
      )}{" "}
      {more > 0 && (
        <>
          <span aria-hidden="true" className="shrink-0">
            +{more}
          </span>
          <span className="sr-only">{plural(t.shopping.moreMeals, more, locale)}</span>
        </>
      )}
    </span>
  );
}

/** An empty plate, until there is something on it. */
function TickMark({ state }: { state: ListItem["state"] }) {
  const Icon = state === "have" ? House : Check;
  return (
    <span className={`grid size-8 shrink-0 place-items-center rounded-full border-[3px] border-enamel ${state === "needed" ? "" : "bg-enamel text-on-enamel"}`}>
      {state === "needed" ? <span className="size-4.5 rounded-full border border-enamel/60" /> : <Icon className="size-5 animate-fade" strokeWidth={3} aria-hidden="true" />}
    </span>
  );
}
