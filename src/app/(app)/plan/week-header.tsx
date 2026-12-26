"use client";

import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { addDays } from "@/domain/dates";
import { useI18n } from "@/i18n/client";
import { plural } from "@/i18n/format";
import { Plate } from "@/ui/plate";
import type { WeekData } from "./week-data";

type WeekHeaderProps = { week: WeekData; onToday: () => void };

/** Stays in sight on a phone. The rim of the plate shows which days are planned, and the text says how many. */
export function WeekHeader({ week: { monday, today, title, range, shortRange, days }, onToday }: WeekHeaderProps) {
  const { t, locale } = useI18n();
  const filled = days.map(({ meals }) => meals.some(({ status }) => status !== "skipped"));
  const count = filled.filter(Boolean).length;
  const isCurrent = days.some(({ date }) => date === today);
  return (
    <header className="sticky top-0 z-10 -mx-4 -mt-[max(1.5rem,env(safe-area-inset-top))] mb-1 flex items-center gap-3 bg-ground px-4 pt-safe-3 pb-3 week:static week:mx-0 week:mb-4 week:gap-5 week:px-0">
      <Plate
        day={isCurrent ? days.findIndex(({ date }) => date === today) : undefined}
        filled={filled}
        className="size-14 shrink-0 rounded-full bg-plate p-0.5 text-rim week:size-20"
      />
      <div className="min-w-0 grow">
        <h1 className="text-lg leading-6 week:text-xl week:leading-9">{title}</h1>
        <p className="text-sm text-muted week:text-base">
          <span className="block week:hidden">{shortRange}</span>
          <span className="hidden week:block">{range}</span>
          {count > 0 && <span className="block">{plural(t.week.planned, count, locale)}</span>}
        </p>
      </div>
      <nav aria-label={t.week.change} className="flex shrink-0 divide-x-2 divide-rim overflow-hidden rounded-control border-2 border-rim bg-surface text-enamel">
        <Step to={`/?woche=${addDays(monday, -7)}`} label={t.week.back} icon={ChevronLeft} />
        <Link
          href="/"
          onClick={(event) => {
            if (!isCurrent) return;
            // Already here, so the page would not move.
            event.preventDefault();
            onToday();
          }}
          className="grid min-h-11 place-items-center px-2.5 text-sm font-semibold -outline-offset-4 hover:bg-enamel-soft week:px-4 week:text-base"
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
    <Link href={to} aria-label={label} className="grid h-11 w-11 place-items-center -outline-offset-4 hover:bg-enamel-soft">
      <Icon className="size-5" aria-hidden="true" />
    </Link>
  );
}
