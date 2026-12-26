"use client";

import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { Ref } from "react";
import { addDays } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import { Plate } from "@/ui/plate";
import { TakeOverButton } from "./take-over-button";
import { isPlanned, type WeekData } from "./week-data";

type WeekHeaderProps = { week: WeekData; onToday: () => void; ref: Ref<HTMLElement> };

/**
 * Stays in sight on a phone, unless large text or a low screen would make it cover the meals. The rim of the plate shows which days are planned, and the text
 * says how many.
 */
export function WeekHeader({ week: { monday, today, title, range, shortRange, days, canTakeOver }, onToday, ref }: WeekHeaderProps) {
  const { t, locale } = useI18n();
  const filled = days.map(isPlanned);
  const count = filled.filter(Boolean).length;
  const isCurrent = days.some(({ date }) => date === today);
  return (
    <header
      ref={ref}
      className="top-0 z-10 -mx-4 -mt-[max(1.5rem,env(safe-area-inset-top))] mb-1 flex flex-wrap items-center gap-2 bg-ground px-4 pt-safe-3 pb-3 max-week:@min-[22rem]:gap-3 @min-[20rem]:flex-nowrap max-week:@min-[20rem]:screen-high:sticky week:mx-0 week:mb-4 week:gap-5 week:px-0"
    >
      <Plate
        day={isCurrent ? days.findIndex(({ date }) => date === today) : undefined}
        filled={filled}
        className="size-11 shrink-0 rounded-full bg-plate p-0.5 text-rim max-week:@min-[22rem]:size-14 week:size-20"
      />
      <div className="min-w-0 grow basis-24">
        <h1 className="text-lg leading-6 [font-stretch:80%] @min-[20.5rem]:whitespace-nowrap week:text-xl week:leading-9 week:[font-stretch:100%]">{title}</h1>
        <p className="text-sm text-muted week:text-base">
          <span className="block week:hidden">{shortRange}</span>
          <span className="hidden week:block">{range}</span>
          {count > 0 && <span className="block">{plural(t.week.planned, count, locale)}</span>}
        </p>
      </div>
      {canTakeOver && days.some(({ meals }) => meals.length > 0) && (
        <div className="hidden shrink-0 week:block">
          <TakeOverButton />
        </div>
      )}
      <nav aria-label={t.week.change} className="flex min-w-0 shrink-0 divide-x-2 divide-rim overflow-hidden rounded-control border-2 border-rim bg-surface text-enamel @max-[11rem]:shrink">
        <Step to={`/?woche=${addDays(monday, -7)}`} label={t.week.back} icon={ChevronLeft} />
        <Link
          href="/"
          onClick={(event) => {
            if (!isCurrent) return;
            // Already here, so the page would not move.
            event.preventDefault();
            onToday();
          }}
          className="grid min-h-11 shrink-0 place-items-center px-2.5 text-sm font-semibold -outline-offset-4 hover:bg-enamel-soft @max-[21rem]:px-1 week:px-4 week:text-base"
        >
          {t.week.today}
        </Link>
        <Step to={`/?woche=${addDays(monday, 7)}`} label={t.week.forward} icon={ChevronRight} />
      </nav>
    </header>
  );
}

function Step({ to, label, icon: Icon }: { to: string; label: string; icon: LucideIcon }) {
  return (
    <Link href={to} aria-label={label} className="grid h-11 w-11 min-w-0 place-items-center -outline-offset-4 hover:bg-enamel-soft">
      <Icon className="size-5" aria-hidden="true" />
    </Link>
  );
}
