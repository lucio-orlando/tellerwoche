"use client";

import { useLayoutEffect, useRef } from "react";
import { isPlannable } from "@/domain/meal";
import { belowHeader } from "@/ui/below-header";
import { DayBand } from "./day-band";
import { useOpenDay, useShownDay } from "./open-day";
import { usePlanner } from "./planner";
import { TakeOverButton } from "./take-over-button";
import type { WeekData } from "./week-data";
import { WeekHeader } from "./week-header";
import { WeekInvitation } from "./week-invitation";

/** For so long after a day has opened, nothing in the week can be tapped, as with everything that appears under a finger. */
const CALM_MS = 500;

/** The week that the planner has. Another one starts from the top. */
export function Week() {
  const { week } = usePlanner();
  return <Days key={week.monday} week={week} />;
}

/**
 * Seven bands below each other on a phone, of which one at most is open, and seven columns on a wide screen. Together
 * they are at least as high as the screen, from edge to edge, so they undo the padding of the page.
 */
function Days({ week }: { week: WeekData }) {
  const { days, today, canTakeOver } = week;
  const { openDay, open } = useOpenDay(week);
  const header = useRef<HTMLElement>(null);
  const bands = useRef<HTMLDivElement>(null);
  const openBand = useRef<HTMLElement>(null);
  const last = useRef<string | null>(undefined);
  /** Something was planned, or can be added to what is over. An empty day to come has its own button. */
  const canOpen = ({ date, meals }: WeekData["days"][number]) => meals.length > 0 || (date < today && isPlannable(date, today));
  const opened = useShownDay(openDay, today, (date) => days.some((day) => day.date === date && canOpen(day)));
  const isOver = days.at(-1)!.date < today;
  // On a phone, all seven days are in view in the week that is looked at most. Whoever has yet to plan it finds the button first.
  const isButtonBelow = days.some(({ date }) => date === today) && days.some(({ meals }) => meals.length > 0);

  useLayoutEffect(() => {
    const isFirst = last.current === undefined;
    if (last.current === opened) return;
    last.current = opened;
    // The columns have nothing to open.
    if (matchMedia("(min-width: 64rem)").matches) return;
    // If the browser has brought back an earlier position, that one counts.
    if (isFirst) return window.scrollY === 0 ? show(openBand.current, header.current) : undefined;
    bands.current?.animate({ pointerEvents: ["none", "none"] }, CALM_MS);
    void showAfterMoving(bands.current, () => show(openBand.current, header.current, "smooth"));
  }, [opened]);

  return (
    <div data-week className={`@container flex flex-col week:@container-normal ${EDGE_TO_EDGE}`}>
      <WeekHeader ref={header} week={week} />
      <div className={`flex grow flex-col ${IN_SIGHT}`}>
        {canTakeOver && (
          <div className={`pt-2 pr-safe-5 pb-3 pl-safe-5 wide:pt-0 wide:pl-safe-7 week:py-3 ${isButtonBelow ? "max-week:hidden" : ""}`}>
            <TakeOverButton />
          </div>
        )}
        <WeekInvitation week={week} />
        {/* Isolated, so that no plate lies over the header. The last band goes on below the edge of a phone held sideways. */}
        <div ref={bands} className="isolate flex grow flex-col wide:max-week:last:*:last:pb-safe-0 week:flex-row">
          {days.map((day) => (
            <DayBand
              key={day.date}
              ref={day.date === opened ? openBand : undefined}
              day={day}
              week={week}
              onToggle={canOpen(day) ? () => open(day.date === opened ? null : day.date) : undefined}
              isOpen={day.date === opened}
              isRoomy={opened ? day.date === opened : isOver || day.date >= today}
            />
          ))}
        </div>
        {canTakeOver && isButtonBelow && (
          <div className="py-3 pr-safe-5 pl-safe-5 wide:pb-safe-3 wide:pl-safe-7 week:hidden">
            <TakeOverButton />
          </div>
        )}
      </div>
    </div>
  );
}

/** The padding of `main`, taken back, and the height of the screen without the bar of the app. */
const EDGE_TO_EDGE = [
  "-mt-[max(1.5rem,env(safe-area-inset-top))] -mr-[max(1rem,env(safe-area-inset-right))] -mb-6 -ml-[max(1rem,env(safe-area-inset-left))]",
  "wide:-mt-6.5 wide:-mr-[max(1.75rem,env(safe-area-inset-right))] wide:-mb-10 wide:-ml-[max(1.75rem,env(safe-area-inset-left))]",
  "min-h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] wide:min-h-[calc(100dvh-4.75rem-env(safe-area-inset-top))]",
].join(" ");

/**
 * Whatever gets the focus comes out from behind the header, where that stays in sight. The ring of a day goes around its
 * whole band, which is higher than its button, the more so on a high screen. `--around` is the room for that.
 */
const IN_SIGHT = [
  belowHeader,
  "[--around:max(2.25rem,5dvh)] max-week:[--header:var(--around)]",
  "max-week:@min-[20rem]:screen-high:[--header:calc(3.25rem+max(1rem,env(safe-area-inset-top))+var(--around))]",
].join(" ");

/** Brings the open band into view if it is not. */
function show(band: HTMLElement | null, header: HTMLElement | null, behavior: ScrollBehavior = "instant") {
  if (!band || !header) return;
  // The header is higher where its text needs two lines, and with large text it does not stay in sight.
  const covered = getComputedStyle(header).position === "sticky" ? header.offsetHeight : 0;
  band.style.scrollMarginTop = `${covered}px`;
  band.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : behavior, block: "nearest" });
}

/** Once the bands have their new height. */
async function showAfterMoving(bands: HTMLElement | null, then: () => void) {
  const moving = bands?.getAnimations({ subtree: true }).filter((animation) => animation instanceof CSSTransition) ?? [];
  await Promise.allSettled(moving.map(({ finished }) => finished));
  then();
}
