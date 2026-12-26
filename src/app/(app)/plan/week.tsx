"use client";

import { CookingPot, CopyPlus, Plus } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { isPlannable, type Slot } from "@/domain/meal";
import { useFreshPage } from "@/client/use-fresh-page";
import { useI18n } from "@/i18n/client";
import { Button, buttonClass } from "@/ui/button";
import { Card } from "@/ui/card";
import { DayPanel } from "./day-panel";
import { usePlanner } from "./planner";
import { TakeOverButton } from "./take-over-button";
import type { WeekData } from "./week-data";
import { WeekHeader } from "./week-header";

/** The rows that all seven columns share: the heading, one for each part of the day in use, what is free, and the totals. */
const ROWS = ["week:grid-rows-[auto_1fr_auto]", "week:grid-rows-[auto_auto_1fr_auto]", "week:grid-rows-[auto_auto_auto_1fr_auto]"];
/** Lunch and dinner are the big meals. The small ones before them are only lines, so that the totals stay in view. */
const PARTS: Slot[][] = [["fruehstueck", "mittagessen"], ["snack", "abendessen"]];

/** The week that the planner has. Another one starts from the top. */
export function Week() {
  const { week } = usePlanner();
  return <Days key={week.monday} week={week} />;
}

/** Days below each other on a phone, with today first in view, and seven columns on wide screens. */
function Days({ week }: { week: WeekData }) {
  const { days, today } = week;
  const todayPanel = useRef<HTMLElement>(null);
  const header = useRef<HTMLElement>(null);
  useFreshPage();
  const parts = PARTS.filter((slots) => days.some(({ meals }) => meals.some(({ slot }) => slots.includes(slot))));
  const isEmpty = parts.length === 0;
  const startsAtTop = useRef(isEmpty);
  // Only when the week opens. If the browser has brought back an earlier position, that one counts.
  useLayoutEffect(() => {
    if (window.scrollY === 0 && !startsAtTop.current) showDay(todayPanel.current, header.current);
  }, []);
  return (
    // Isolated, so that nothing in here lies over a dialog.
    <div data-week className="@container isolate">
      <WeekHeader ref={header} week={week} onToday={() => showDay(todayPanel.current, header.current, "smooth")} />
      <div className="grid gap-4">
        {isEmpty && <FirstStep week={week} />}
        <div className={`grid gap-4 week:grid-cols-7 week:gap-x-1.5 week:gap-y-0 ${isEmpty ? "" : "week:min-h-[calc(100dvh-14rem)]"} ${ROWS[parts.length]}`}>
          {days.map((day) => (
            <DayPanel key={day.date} ref={day.date === today ? todayPanel : undefined} day={day} parts={parts} week={week} />
          ))}
        </div>
        {/* The header of a phone has no room for it. */}
        {week.canTakeOver && !isEmpty && (
          <div className="justify-self-center week:hidden">
            <TakeOverButton />
          </div>
        )}
      </div>
    </div>
  );
}

/** On wide screens the whole week is in view anyway, and today of another week is not there. */
function showDay(panel: HTMLElement | null, header: HTMLElement | null, behavior: ScrollBehavior = "instant") {
  if (!panel || !header || matchMedia("(min-width: 64rem)").matches) return;
  // The header is higher where its text needs two lines, and with large text it does not stay in sight.
  const covered = getComputedStyle(header).position === "sticky" ? header.offsetHeight : 0;
  panel.style.scrollMarginTop = `calc(${covered}px + 0.5rem)`;
  panel.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : behavior, block: "start" });
}

/** An empty week starts with one meal, and a household without recipes with a recipe. */
function FirstStep({ week: { days, today, hasRecipes, canTakeOver } }: { week: WeekData }) {
  const { t } = useI18n();
  const { open, takeOver } = usePlanner();
  const isPast = days.at(-1)!.date < today;
  if (!days.some(({ date }) => isPlannable(date, today))) return <Invitation title={t.week.tooFarTitle} text={t.week.tooFarText} />;
  const isCurrent = !isPast && days[0]!.date <= today;
  const plan = () => open({ date: isCurrent ? today : days[0]!.date, slot: "abendessen" });
  if (isPast) return <Invitation title={t.week.emptyPastTitle} text={t.week.emptyPastText} />;
  const again = canTakeOver && (
    <Button variant="secondary" onClick={takeOver}>
      <CopyPlus className="size-5 shrink-0" aria-hidden="true" />
      {t.takeOver.title}
    </Button>
  );
  if (!hasRecipes) {
    return (
      <Invitation title={t.week.noRecipesTitle} text={t.week.noRecipesText}>
        <Link href="/rezepte/neu" className={buttonClass()}>
          <CookingPot className="size-5" aria-hidden="true" />
          {t.recipes.add}
        </Link>
        <Button variant="secondary" onClick={plan}>
          {t.week.noRecipesOther}
        </Button>
        {again}
      </Invitation>
    );
  }
  return (
    <Invitation title={isCurrent ? t.week.emptyTitle : t.week.emptyLaterTitle} text={canTakeOver ? t.week.emptyTextAgain : t.week.emptyText}>
      <Button onClick={plan}>
        <Plus className="size-5" aria-hidden="true" />
        {t.week.emptyAction}
      </Button>
      {again}
    </Invitation>
  );
}

/** Without the plate of other empty screens: here, the one above already shows seven empty days. */
function Invitation({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <Card>
      <div className="grid justify-items-center gap-2 py-3 text-center">
        <h2 className="text-lg">{title}</h2>
        <p className="max-w-sm text-balance text-muted">{text}</p>
        {/* With very large text, one long word would make the whole week wider than the screen, so it breaks, and has no icon. */}
        {children && (
          <div className="mt-3 flex flex-wrap justify-center gap-3 *:hyphens-auto *:wrap-anywhere @max-[14rem]:[&_svg]:hidden">{children}</div>
        )}
      </div>
    </Card>
  );
}
