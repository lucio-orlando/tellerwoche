import { addDays, daysOf } from "./dates";

// The weight of a person, in whole grams. What a day shows jumps with water and salt, so the average of a week
// is what counts. It is only calculated from as many days as can carry it.

/** What was measured on a day, written "YYYY-MM-DD". There is one per day at most. */
export type Weighing = { day: string; weight: number };

export const MIN_WEIGHT = 20_000;
export const MAX_WEIGHT = 400_000;
/** Scales show one decimal, and so does the app. */
export const WEIGHT_STEP = 100;
/** Anything before is a typing error. */
export const FIRST_DAY = "2000-01-01";

const DAYS_OF_AVERAGE = 7;
export const NEEDED_FOR_AVERAGE = 3;

/** Far more than any weight. Whatever is longer is not even read. */
const MAX_LENGTH = 20;

/** Kilos with one decimal at most, after a point or a comma. Null for anything else. */
export function readWeight(typed: string): number | null {
  if (typed.length > MAX_LENGTH) return null;
  const kilos = /^([0-9]{1,3}(?:[.,][0-9])?)(?: ?kg)?$/i.exec(typed.trim())?.[1];
  if (!kilos) return null;
  // Rounded, as 72.4 has no exact form in binary.
  const weight = Math.round(Number(kilos.replace(",", ".")) * 1000);
  return weight >= MIN_WEIGHT && weight <= MAX_WEIGHT ? weight : null;
}

export type Average = {
  /** Null if there are too few measurements. */
  average: number | null;
  /** How many of them are missing. */
  missing: number;
};

/** Of what was measured in the seven days up to this one. */
export function averageOn(weighings: Weighing[], day: string): Average {
  const first = addDays(day, 1 - DAYS_OF_AVERAGE);
  return averageOf(weighings.flatMap((one) => (one.day >= first && one.day <= day ? one.weight : [])));
}

function averageOf(weights: number[]): Average {
  const missing = Math.max(0, NEEDED_FOR_AVERAGE - weights.length);
  return { missing, average: missing > 0 ? null : weights.reduce((sum, weight) => sum + weight, 0) / weights.length };
}

/**
 * From the average a week before to the one of this day, in steps of `WEIGHT_STEP`. Null unless there are both. They
 * are rounded first, or the change would contradict what the page shows of them.
 */
export function weekChange(weighings: Weighing[], day: string): number | null {
  const [before, now] = [addDays(day, -DAYS_OF_AVERAGE), day].map((end) => averageOn(weighings, end).average);
  return before == null || now == null ? null : toStep(now) - toStep(before);
}

const toStep = (weight: number) => Math.round(weight / WEIGHT_STEP) * WEIGHT_STEP;

/** In percent of the width and height, from the upper left corner. */
export type Point = { x: number; y: number };

type DayAverage = { day: string; average: number };

export type WeightChart = {
  dots: Point[];
  /** The averages. Where one is missing, a line ends, and the next one starts after that. */
  lines: Point[][];
  /** Weights at equal distances, from the upper edge to the lower one. */
  ticks: number[];
  /** The days in the middle of each third of the width. */
  days: string[];
  count: number;
  lowest: number;
  highest: number;
  /** The first and the last in the period, which can be far from its ends. Null if there is none. */
  averages: { first: DayAverage; last: DayAverage } | null;
};

/** The last `length` days up to today. Null if nothing was measured in them. */
export function chartOf(weighings: Weighing[], today: string, length: number): WeightChart | null {
  const weightOn = new Map(weighings.map(({ day, weight }) => [day, weight]));
  // The first days of the line need those before the period.
  const allDays = daysOf(addDays(today, 2 - length - DAYS_OF_AVERAGE), today);
  const all = allDays.map((day) => weightOn.get(day));
  const measured = all.slice(DAYS_OF_AVERAGE - 1);
  const averages = measured.map((_, i) => averageOf(all.slice(i, i + DAYS_OF_AVERAGE).filter((weight) => weight !== undefined)).average);

  const weights = measured.filter((weight) => weight !== undefined);
  if (weights.length === 0) return null;
  const known = averages.flatMap((average, i) => (average === null ? [] : { day: allDays[i + DAYS_OF_AVERAGE - 1]!, average }));
  const ticks = ticksFor([...weights, ...known.map(({ average }) => average)]);
  const [top, bottom] = [ticks[0]!, ticks.at(-1)!];
  const at = (index: number, weight: number): Point => ({
    x: percent((index + 0.5) / length),
    y: percent((top - weight) / (top - bottom)),
  });

  const lines: Point[][] = [];
  for (const [i, average] of averages.entries()) {
    if (average === null) continue;
    if (i === 0 || averages[i - 1] === null) lines.push([]);
    lines.at(-1)!.push(at(i, average));
  }
  return {
    dots: measured.flatMap((weight, i) => (weight === undefined ? [] : at(i, weight))),
    lines,
    ticks,
    days: [1, 3, 5].map((sixth) => addDays(today, Math.floor((length * sixth) / 6) - length + 1)),
    count: weights.length,
    lowest: Math.min(...weights),
    highest: Math.max(...weights),
    averages: known.length > 0 ? { first: known[0]!, last: known.at(-1)! } : null,
  };
}

/** Enough digits for a wide screen. */
const percent = (part: number) => Math.round(part * 10_000) / 100;

/** The smallest range that is shown. Over a smaller one, the usual ups and downs would look like something. */
const MIN_RANGE = 2000;
const MAX_STEPS = 4;
const STEPS = [1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000];

/** Whole kilos around all of these weights, with few enough steps to read them on a phone. */
function ticksFor(weights: number[]): number[] {
  const [lowest, highest] = [Math.min(...weights), Math.max(...weights)];
  const padding = Math.max(0, MIN_RANGE - (highest - lowest)) / 2;
  const edges = (step: number) => [Math.floor((lowest - padding) / step), Math.ceil((highest + padding) / step)] as const;
  const step = STEPS.find((step) => edges(step)[1] - edges(step)[0] <= MAX_STEPS)!;
  const [bottom, top] = edges(step);
  return Array.from({ length: top - bottom + 1 }, (_, i) => (top - i) * step);
}
