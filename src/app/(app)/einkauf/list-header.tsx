"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { fill, formatNumber, pluralForm } from "@/i18n/format";
import type { ListView } from "@/server/shopping";
import { FilledText } from "@/ui/filled-text";
import { SettingsLink } from "@/ui/settings-link";
import { endNeedsDate } from "./list-days";
import type { Row } from "./rows";
import { dayText, weekdayText } from "./texts";

type ListHeaderProps = {
  list: ListView;
  rows: Row[];
  today: string;
  /** Whether it stays in sight while the list scrolls, for which it has to be low. */
  sticks: boolean;
  /** The buttons for the days. */
  children: ReactNode;
};

/**
 * What is still missing, and the buttons for the days below it, in sight all the time unless there are many of them, or
 * large text or a low screen leaves no room. On a phone, the title above them scrolls away. On wide screens, all of it
 * stays, and number and title share a line. So that both work with the same parts, some boxes are only there in one of
 * the two.
 */
export function ListHeader({ list, rows, today, sticks, children }: ListHeaderProps) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <header className={`pointer-events-auto max-wide:contents ${WIDE_BLOCK} ${sticks ? WIDE_STICKS : ""}`}>
      {/* Above the strip that hides the list below the clock of the phone. */}
      <div className="relative z-11 flex items-start gap-2">
        <h1 className="min-w-0 grow text-xl @max-[20rem]:text-beside-settings-xl">{t.shopping.title}</h1>
        <SettingsLink />
      </div>
      <div className={`wide:contents ${PHONE_BLOCK} ${sticks ? PHONE_STICKS : ""}`}>
        <p aria-live="polite" aria-atomic="true" className="text-muted">
          <HowMany list={list} rows={rows} day={(endNeedsDate(list.endDate, today) ? dayText : weekdayText)(list.endDate, i18n)} />
        </p>
        {children && <div className="mt-2.5 wide:mt-4 wide:basis-full">{children}</div>}
      </div>
    </header>
  );
}

/** Both reach a little beyond the lines, whose surface under a finger does so too. */
const PHONE_BLOCK = "relative z-10 -mx-4 bg-ground px-4 pt-1.5 pb-2.5";
const WIDE_BLOCK =
  "wide:z-10 wide:-mx-5 wide:-mt-3 wide:flex wide:flex-wrap wide:items-baseline wide:gap-x-3.5 wide:bg-ground wide:px-5 wide:pt-3 wide:pb-2.5";

/** Below the clock of the phone, with a strip behind that. */
const PHONE_STICKS =
  "@min-[20rem]:screen-high:sticky @min-[20rem]:screen-high:top-[env(safe-area-inset-top)] " +
  "before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top)] before:bg-ground";
/** Below the bar with the navigation. */
const WIDE_STICKS = "wide:screen-high:sticky wide:screen-high:top-19";

/** How much is open, and up to when the list goes. The number stands out. */
function HowMany({ list, rows, day }: { list: ListView; rows: Row[]; day: string }) {
  const { t, locale } = useI18n();
  const open = rows.filter(({ state }) => state === "needed").length;
  if (list.items.length === 0) return fill(t.shopping.until, { day });
  if (open === 0) return fill(t.shopping.settledUntil, { day });
  return (
    <FilledText text={fill(pluralForm(t.shopping.openUntil, open, locale), { day })} name="count">
      <strong className="font-bold text-ink">{formatNumber(open, locale)}</strong>
    </FilledText>
  );
}
