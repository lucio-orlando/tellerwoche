"use client";

import { CookingPot, Plus } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef } from "react";
import { SLOTS } from "@/domain/meal";
import { useI18n } from "@/i18n/client";
import { Button, buttonClass } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { DayPanel } from "./day-panel";
import { PlannerProvider, usePlanner } from "./planner";
import { useFreshWeek } from "./use-fresh-week";
import type { WeekData } from "./week-data";
import { WeekHeader } from "./week-header";

/** The rows that all seven columns share: the heading, one for each slot in use, what is free, and the totals. */
const ROWS = [
  "week:grid-rows-[auto_1fr_auto]",
  "week:grid-rows-[auto_auto_1fr_auto]",
  "week:grid-rows-[auto_auto_auto_1fr_auto]",
  "week:grid-rows-[auto_auto_auto_auto_1fr_auto]",
  "week:grid-rows-[auto_auto_auto_auto_auto_1fr_auto]",
];

/** The week: days below each other on a phone, with today first in view, and seven columns on wide screens. */
export function Week({ week }: { week: WeekData }) {
  const { days, today } = week;
  const todayPanel = useRef<HTMLElement>(null);
  useFreshWeek();
  // Only when the week opens. If the browser has brought back an earlier position, that one counts.
  useLayoutEffect(() => {
    if (window.scrollY === 0) showDay(todayPanel.current);
  }, []);
  const slots = SLOTS.filter((slot) => days.some(({ meals }) => meals.some((meal) => meal.slot === slot)));
  const isEmpty = slots.length === 0;
  return (
    <PlannerProvider week={week}>
      <div data-week>
        <WeekHeader week={week} onToday={() => showDay(todayPanel.current, "smooth")} />
        <div className="grid gap-4">
          {isEmpty && <FirstStep week={week} />}
          <div className={`grid gap-4 week:grid-cols-7 week:gap-x-1.5 week:gap-y-0 ${isEmpty ? "" : "week:min-h-[calc(100dvh-14rem)]"} ${ROWS[slots.length]}`}>
            {days.map((day) => (
              <DayPanel key={day.date} ref={day.date === today ? todayPanel : undefined} day={day} slots={slots} week={week} />
            ))}
          </div>
        </div>
      </div>
    </PlannerProvider>
  );
}

/** On wide screens the whole week is in view anyway, and today of another week is not there. */
function showDay(panel: HTMLElement | null, behavior: ScrollBehavior = "instant") {
  if (!panel || matchMedia("(min-width: 64rem)").matches) return;
  panel.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : behavior, block: "start" });
}

/** An empty week starts with one meal, and a household without recipes with a recipe. */
function FirstStep({ week: { days, today, hasRecipes } }: { week: WeekData }) {
  const { t } = useI18n();
  const { open } = usePlanner();
  const isPast = days.at(-1)!.date < today;
  const isCurrent = !isPast && days[0]!.date <= today;
  const plan = () => open({ date: isCurrent ? today : days[0]!.date, slot: "abendessen" });
  if (isPast) {
    return (
      <Card>
        <EmptyState title={t.week.emptyPastTitle} text={t.week.emptyPastText} />
      </Card>
    );
  }
  if (!hasRecipes) {
    return (
      <Card>
        <EmptyState title={t.week.noRecipesTitle} text={t.week.noRecipesText}>
          <div className="grid gap-3">
            <Link href="/rezepte/neu" className={buttonClass()}>
              <CookingPot className="size-5" aria-hidden="true" />
              {t.recipes.add}
            </Link>
            <Button variant="secondary" onClick={plan}>
              {t.week.noRecipesOther}
            </Button>
          </div>
        </EmptyState>
      </Card>
    );
  }
  return (
    <Card>
      <EmptyState title={isCurrent ? t.week.emptyTitle : t.week.emptyLaterTitle} text={t.week.emptyText}>
        <Button onClick={plan}>
          <Plus className="size-5" aria-hidden="true" />
          {t.week.emptyAction}
        </Button>
      </EmptyState>
    </Card>
  );
}
