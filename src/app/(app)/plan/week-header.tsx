"use client";

import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { Ref } from "react";
import { addDays } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import { SettingsLink } from "@/ui/settings-link";
import type { WeekData } from "./week-data";

/**
 * Which week it is, and the way to the others. It stays in sight on a phone, unless large text or a low screen would
 * make it cover the meals. From 64rem on it lies in the bar at the top, beside the settings.
 */
export function WeekHeader({ week: { monday, today, title, range, shortRange, days }, ref }: { week: WeekData; ref: Ref<HTMLElement> }) {
  const { t } = useI18n();
  const isCurrent = days.some(({ date }) => date === today);
  // "18.–24. Januar" has room on a phone, on the smallest only without the way back. Two months or a long one do not.
  const isLong = range.length > (isCurrent ? 18 : 15);
  const [whole, short] = isLong
    ? ["@max-[28rem]:hidden week:max-[80rem]:hidden", "@min-[28rem]:hidden week:min-[80rem]:hidden"]
    : isCurrent
      ? ["@max-[20rem]:hidden", "@min-[20rem]:hidden week:hidden"]
      : ["@max-[24rem]:hidden", "@min-[24rem]:hidden week:hidden"];
  return (
    <header
      ref={ref}
      // Two lines need some air below them, one has it already.
      className={`top-0 z-10 flex items-start gap-2 bg-ground pt-safe-6 pr-safe-4 pl-safe-1 max-week:@min-[20rem]:screen-high:sticky wide:top-19 wide:pt-4 wide:pb-2 wide:pl-safe-4 week:fixed week:top-0 week:right-[calc(max(1.75rem,env(safe-area-inset-right))+3.75rem)] week:h-[calc(4.75rem+env(safe-area-inset-top))] week:items-center week:p-0 week:pt-safe-0 ${isCurrent ? "" : "pb-2"}`}
    >
      <nav aria-label={t.week.change} className="flex min-w-0 grow flex-wrap items-center @min-[20rem]:flex-nowrap week:flex-nowrap">
        <div className="flex min-w-0 items-center">
          <Step to={`/?woche=${addDays(monday, -7)}`} label={t.week.back} icon={ChevronLeft} />
          <h1 className="min-w-0 text-row leading-tight font-bold @max-[24rem]:text-base">
            <span className={isCurrent ? "sr-only" : "block text-sm font-medium tracking-normal @min-[20rem]:whitespace-nowrap"}>{title}</span>{" "}
            <span className={whole}>{range}</span>
            <span className={short}>{shortRange}</span>
          </h1>
          <Step to={`/?woche=${addDays(monday, 7)}`} label={t.week.forward} icon={ChevronRight} />
        </div>
        {!isCurrent && (
          <Link href="/" className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full px-2 text-base font-semibold hover:bg-quiet @max-[24rem]:px-1.5">
            {t.week.today}
          </Link>
        )}
      </nav>
      <SettingsLink />
    </header>
  );
}

function Step({ to, label, icon: Icon }: { to: string; label: string; icon: LucideIcon }) {
  return (
    <Link href={to} aria-label={label} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-quiet @max-[20rem]:size-[44px]">
      <Icon className="size-6" aria-hidden="true" />
    </Link>
  );
}
