"use client";

import { Check, CircleHelp, Ellipsis, House } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { ListItem } from "@/server/shopping";
import { RowDays, type TagLook } from "./row-days";
import type { Row } from "./rows";
import { amountText, mayBeThere, plannedText, reasonText, settledText } from "./texts";

type ListLineProps = {
  row: Row;
  /** What it was when the lines last moved. Its texts stay until the next time, and with them the height. */
  asPlaced: Row;
  /** Those it is needed for. */
  days: string[];
  tags: TagLook;
  isGone: boolean;
  isLeaving: boolean;
  isSettled?: boolean;
  onToggle: () => void;
  onOpen: () => void;
};

/** Whoever goes through the lines with the keyboard sees each one between what stays at the top and at the bottom. */
const IN_SIGHT = "scroll-mt-32 scroll-mb-40 wide:scroll-mb-4";

/** One tap anywhere on the line ticks it, and one on the amount opens everything else. With large text, the amount stands below. */
export function ListLine({ row, asPlaced, days, tags, isGone, isLeaving, isSettled, onToggle, onOpen }: ListLineProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const isTicked = row.state !== "needed";
  // A tick does not book what is only planned.
  const planned = isSettled ? null : plannedText(asPlaced, i18n);
  const amount = row.grams === null ? planned : amountText(row.grams, row.portions, i18n);
  return (
    <li
      data-line={row.id}
      data-leaving={isLeaving || undefined}
      inert={isGone}
      className="grid grid-rows-[1fr] transition-[grid-template-rows,opacity] duration-200 ease-out data-leaving:grid-rows-[0fr] data-leaving:opacity-0"
    >
      <div className={`flex min-h-0 flex-wrap items-stretch justify-end overflow-hidden ${isGone ? "opacity-50" : ""}`}>
        <button
          type="button"
          role="checkbox"
          aria-checked={isTicked}
          onClick={onToggle}
          className={`flex min-h-14 min-w-0 grow basis-40 items-center gap-3.5 px-4 py-2 text-left -outline-offset-4 active:bg-quiet wide:px-5 ${IN_SIGHT}`}
        >
          <TickMark state={row.state} />
          <span className="min-w-0 grow">
            <span className={`block leading-6.5 ${isSettled ? "font-medium" : "text-row font-semibold @max-[15rem]:text-base"}`}>
              <span lang={row.origin === "plan" ? "de" : undefined} className={`hyphens-auto ${isTicked ? "text-muted line-through decoration-2" : ""}`}>
                {row.text}
              </span>
              {/* Nobody needs it any more, and text on a day is never see-through. */}
              <span className={isGone ? "invisible" : ""}>
                <RowDays days={days} {...tags} />
              </span>
            </span>
            {isSettled ? (
              // Taken back, it keeps its height until it moves.
              <span className={`block text-sm text-muted ${isTicked ? "" : "invisible"}`}>{settledText(isTicked ? row : asPlaced, i18n)}</span>
            ) : (
              <Why row={asPlaced} />
            )}
          </span>
        </button>
        {/* It lies on the padding of the name, which is only needed where the amount stands below. */}
        <button
          type="button"
          onClick={onOpen}
          aria-label={amount ? fill(t.shopping.details, { amount, name: row.text }) : fill(t.shopping.more, { name: row.text })}
          className={`-ml-3 flex min-h-11 min-w-14 shrink-0 items-center justify-end py-2 pr-4 pl-3 text-muted -outline-offset-4 hover:text-ink active:text-ink wide:pr-5 ${IN_SIGHT}`}
        >
          {amount ? (
            // As narrow as its longest part, so that the weight in brackets goes below the pieces and leaves the name its room.
            <span className={`w-min text-right leading-5 font-medium wrap-normal tabular-nums ${row.grams === null ? "@min-[18rem]:whitespace-nowrap" : ""}`}>{amount}</span>
          ) : (
            <Ellipsis className="size-6" aria-hidden="true" />
          )}
        </button>
      </div>
    </li>
  );
}

/** Below the name, only if there is something to say: that it comes on top, why no meal needs it, and that it may still be there. */
function Why({ row }: { row: Row }) {
  const i18n = useI18n();
  const { t } = i18n;
  const texts = [row.isExtra && t.shopping.extra, reasonText(row, i18n)].filter(Boolean);
  const isDoubtful = row.atHome !== null && mayBeThere(row.atHome);
  if (texts.length === 0 && !isDoubtful) return null;
  return (
    <span className="flex flex-wrap gap-x-3 text-sm text-muted">
      {texts.map((text) => (
        <span key={String(text)}>{text} </span>
      ))}
      {isDoubtful && (
        <span className="flex items-center gap-1">
          <CircleHelp className="size-4 shrink-0 @max-[15rem]:hidden" aria-hidden="true" />
          {t.shopping.doubt}
        </span>
      )}
    </span>
  );
}

/** Looks like the checkboxes of the app, see `checkboxClass`. A house says that it was still at home. */
function TickMark({ state }: { state: ListItem["state"] }) {
  const Icon = state === "have" ? House : Check;
  return (
    <span className={`grid size-7 shrink-0 place-items-center rounded-[0.5625rem] border-[2.5px] border-ink ${state === "needed" ? "" : "bg-ink text-ground"}`}>
      {state !== "needed" && <Icon className="size-4.5 animate-fade" strokeWidth={3.5} aria-hidden="true" />}
    </span>
  );
}
