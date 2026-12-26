"use client";

import { useState } from "react";
import { addDays, dateOf } from "@/domain/dates";
import { averageOn, chartOf, type Point, type Weighing, type WeightChart, weekChange } from "@/domain/weight";
import { useI18n } from "@/i18n/client";
import { fill, formatDate, plural } from "@/i18n/format";
import type { Locale } from "@/i18n/locale";
import { ChoiceTile } from "@/ui/choice-tile";
import { Section } from "@/ui/section";
import { changeText, kilos } from "./texts";

const PERIODS = { month: 31, quarter: 92, year: 365 };
type Period = keyof typeof PERIODS;

type CourseProps = { weighings: Weighing[]; today: string };

/** The number that counts, and how it got there. Neither says whether that is good or bad. */
export function Course({ weighings, today }: CourseProps) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const [period, setPeriod] = useState<Period>("month");
  const { average, missing } = averageOn(weighings, today);
  const change = weekChange(weighings, today);
  return (
    <Section title={t.weight.average}>
      <div className="@container">
        {average === null ? (
          <p className="text-pretty">
            {t.weight.needed} {plural(t.weight.missing, missing, locale)}
          </p>
        ) : (
          <>
            <p className="flex flex-wrap items-baseline gap-x-2 font-bold tabular-nums [font-stretch:80%]">
              <span className="text-xl @min-[14rem]:text-display">{kilos(average, locale)}</span>{" "}
              <span className="text-lg">{t.weight.kg}</span>
            </p>
            {change !== null && <p className="mt-1 text-muted">{changeText(change, i18n)}</p>}
          </>
        )}
      </div>
      {weighings.length > 0 && (
        <>
          <fieldset>
            <legend className="sr-only">{t.weight.period}</legend>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5rem),1fr))] gap-1.5">
              {(Object.keys(PERIODS) as Period[]).map((one) => (
                <ChoiceTile key={one} name="period" isChecked={one === period} onChoose={() => setPeriod(one)}>
                  {t.weight.periods[one]}
                </ChoiceTile>
              ))}
            </div>
          </fieldset>
          <Chart chart={chartOf(weighings, today, PERIODS[period])} period={period} today={today} />
        </>
      )}
    </Section>
  );
}

/**
 * Its lengths are percent and its letters stand beside it, so both keep their size on every screen. For screen
 * readers it is one sentence, and the list below has the numbers.
 */
function Chart({ chart, period, today }: { chart: WeightChart | null; period: Period; today: string }) {
  const { t, locale } = useI18n();
  if (!chart) return <p className="text-muted">{t.weight.nothing}</p>;
  const { dots, lines, ticks, days, count, lowest, highest, averages } = chart;
  const isYear = period === "year";
  const sentence = [
    fill(plural(t.weight.chart, count, locale), {
      from: longDate(addDays(today, 1 - PERIODS[period]), locale), to: longDate(today, locale), lowest: kilos(lowest, locale), highest: kilos(highest, locale),
    }),
    averages && fill(t.weight.chartLine, { first: kilos(averages.first, locale), last: kilos(averages.last, locale) }),
  ];
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-4 pt-2.5 text-sm text-muted">
        {/* Half a line above and below, so that each number stands at its line. */}
        <div aria-hidden="true" className="-my-2.5 flex flex-col justify-between text-right tabular-nums">
          {ticks.map((grams) => (
            <span key={grams}>{grams / 1000}</span>
          ))}
        </div>
        <svg role="img" aria-label={sentence.filter(Boolean).join(" ")} suppressHydrationWarning className="h-48 w-full overflow-visible">
          {ticks.map((grams, i) => {
            const y = `${(i * 100) / (ticks.length - 1)}%`;
            return <line key={grams} x1="0" x2="100%" y1={y} y2={y} strokeWidth="2" className="stroke-ground" />;
          })}
          {dots.map(({ x, y }) => (
            <circle key={x} cx={`${x}%`} cy={`${y}%`} r={isYear ? 1.75 : 3} className="fill-outline" />
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="overflow-visible">
            {lines.map((line) => (
              <path
                key={line[0]!.x}
                d={pathOf(line)}
                vectorEffect="non-scaling-stroke"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="fill-none stroke-enamel"
              />
            ))}
          </svg>
        </svg>
        <div aria-hidden="true" className="col-start-2 grid grid-cols-3 text-center">
          {days.map((day) => (
            <span key={day} suppressHydrationWarning>
              {formatDate(dateOf(day), locale, isYear ? { month: "short", year: "numeric" } : { day: "numeric", month: "short" })}
            </span>
          ))}
        </div>
      </div>
      <Key hasLine={lines.length > 0} />
    </div>
  );
}

/** A line of one point starts and ends there, and its round ends make it a dot. */
const pathOf = (line: Point[]) => `M${[line[0]!, ...line].map(({ x, y }) => `${x} ${y}`).join("L")}`;

const longDate = (day: string, locale: Locale) =>
  formatDate(dateOf(day), locale, { day: "numeric", month: "long", year: "numeric" });

/** What the dots and the line are. */
function Key({ hasLine }: { hasLine: boolean }) {
  const { t } = useI18n();
  return (
    <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
      <span className="flex items-center gap-2">
        <svg viewBox="0 0 6 6" className="size-1.5 shrink-0 fill-outline" aria-hidden="true">
          <circle cx="3" cy="3" r="3" />
        </svg>
        {t.weight.measured}
      </span>
      {hasLine && (
        <span className="flex items-center gap-2">
          <svg viewBox="0 0 20 3" className="h-[3px] w-5 shrink-0 fill-enamel" aria-hidden="true">
            <rect width="20" height="3" rx="1.5" />
          </svg>
          {t.weight.line}
        </span>
      )}
    </p>
  );
}
