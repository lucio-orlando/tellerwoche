"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { fill, formatNumber, plural } from "@/i18n/format";
import type { ListView } from "@/server/shopping";
import { SettingsLink } from "@/ui/settings-link";
import type { Row } from "./rows";
import { dayText, weekdayText } from "./texts";

type ListHeaderProps = {
  list: ListView;
  rows: Row[];
  /** Whether the last day needs its date. */
  withDate: boolean;
  /** There is room for it all the time. */
  isLow: boolean;
  /** The buttons for the days. */
  children: ReactNode;
};

/**
 * What is still missing, and the buttons for the days below it, in sight all the time unless large text or a low screen
 * leaves no room. On a phone, the title above them scrolls away. On wide screens, all of it stays, and number and title
 * share a line. So that both work with the same parts, some boxes are only there in one of the two.
 */
export function ListHeader({ list, rows, withDate, isLow, children }: ListHeaderProps) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <header className="pointer-events-auto max-wide:contents wide:z-10 wide:-mx-5 wide:-mt-3 wide:flex wide:flex-wrap wide:items-baseline wide:gap-x-3.5 wide:bg-ground wide:px-5 wide:pt-3 wide:pb-2.5 wide:screen-high:sticky wide:screen-high:top-19">
      {/* Above the strip that hides the list below the clock of the phone. */}
      <div className="relative z-11 flex items-start gap-2">
        <h1 className="min-w-0 grow text-xl @max-[20rem]:text-beside-settings-xl">{t.shopping.title}</h1>
        <SettingsLink />
      </div>
      <div
        className={`relative z-10 -mx-4 bg-ground px-4 pt-1.5 pb-2.5 before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top)] before:bg-ground wide:contents ${isLow ? "@min-[20rem]:screen-high:sticky @min-[20rem]:screen-high:top-[env(safe-area-inset-top)]" : ""}`}
      >
        <p aria-live="polite" aria-atomic="true" className="text-muted">
          <HowMany list={list} rows={rows} day={(withDate || list.hasEnded ? dayText : weekdayText)(list.endDate, i18n)} />
        </p>
        {children && <div className="mt-2.5 wide:mt-4 wide:basis-full">{children}</div>}
      </div>
    </header>
  );
}

/** How much is open, and up to when the list goes. The number stands out. */
function HowMany({ list, rows, day }: { list: ListView; rows: Row[]; day: string }) {
  const { t, locale } = useI18n();
  const open = rows.filter(({ state }) => state === "needed").length;
  if (list.items.length === 0) return fill(t.shopping.until, { day });
  if (open === 0) return fill(t.shopping.settledUntil, { day });
  const text = fill(plural(t.shopping.openUntil, open, locale), { day });
  const number = formatNumber(open, locale);
  const at = text.indexOf(number);
  return (
    <>
      {text.slice(0, at)}
      <strong className="font-bold text-ink">{number}</strong>
      {text.slice(at + number.length)}
    </>
  );
}
