"use client";

import { Check, Ellipsis, House } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { ListItem, ListMeal } from "@/server/shopping";
import type { Row } from "./rows";
import { amountText, doubtText, purposeText, reasonText, settledText } from "./texts";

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
  const amount = row.grams === null ? null : amountText(row.grams, row.portions, i18n);
  const note = isSettled ? settledText(row, i18n) : purposeText(row, meals, i18n) || reasonText(asPlaced, i18n);
  const doubt = isSettled ? "" : doubtText(asPlaced, i18n);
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
          <span className="min-w-0">
            <span lang={row.origin === "plan" ? "de" : undefined} className={`block leading-6 font-semibold ${isSettled ? "" : "text-lg [font-stretch:88%]"} ${isTicked ? "text-muted line-through decoration-2" : ""}`}>
              {row.text}
              {row.isExtra && <span className="ml-2 inline-block rounded-full bg-enamel-soft px-2.5 align-middle text-sm font-semibold text-enamel no-underline [font-stretch:100%]">{t.shopping.extra}</span>}
            </span>
            {note && <span className="block text-sm text-muted">{note}</span>}
            {doubt && <span className="block text-sm font-semibold">{doubt}</span>}
          </span>
        </button>
        <button
          type="button"
          onClick={onOpen}
          aria-label={amount ? fill(t.shopping.details, { amount, name: row.text }) : fill(t.shopping.more, { name: row.text })}
          className="group ml-auto flex min-h-12 min-w-14 shrink-0 items-center justify-end py-2 pr-2.5 pl-1 -outline-offset-4"
        >
          {amount ? (
            <span className={`grid min-h-11 max-w-30 place-items-center rounded-control px-3 text-center leading-5 font-semibold tabular-nums [font-stretch:88%] ${isTicked ? "text-muted" : "bg-ground group-active:bg-enamel-soft"}`}>
              {amount}
            </span>
          ) : (
            <Ellipsis className="mr-2 size-6 text-muted" aria-hidden="true" />
          )}
        </button>
      </div>
    </li>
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
