import { describe, expect, test } from "vitest";
import { changeText, chartText, kilos } from "@/app/(app)/einstellungen/gewicht/texts";
import { addDays } from "@/domain/dates";
import { averageOn, chartOf, type Weighing, weekChange } from "@/domain/weight";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { seeded } from "./seeded";

const TODAY = "2026-12-26";
const german = { t: messages["de-CH"], locale: "de-CH" } as const;
const measured = (byDaysAgo: Record<number, number>): Weighing[] =>
  Object.entries(byDaysAgo).map(([daysAgo, kilos]) => ({ day: addDays(TODAY, -Number(daysAgo)), weight: Math.round(kilos * 1000) }));

test("the change is always the difference of the two averages that are shown", () => {
  const random = seeded(26);
  const wrong: string[] = [];
  for (let round = 0; round < 5000; round++) {
    const start = 20 + random() * 378;
    const course: Record<number, number> = {};
    for (let day = 0; day < 14; day++) if (random() < 0.7) course[day] = Math.round((start + random() * 2) * 10) / 10;
    const weighings = measured(course);
    const change = weekChange(weighings, TODAY);
    if (change === null) continue;
    const [before, now] = [addDays(TODAY, -7), TODAY].map((day) => kilos(averageOn(weighings, day).average!, "de-CH"));
    const difference = Math.round((Number(now) - Number(before)) * 10) / 10;
    const expected =
      difference === 0 ? "Gleich viel wie vor einer Woche" : `${Math.abs(difference).toFixed(1)} kg ${difference < 0 ? "weniger" : "mehr"} als vor einer Woche`;
    if (changeText(change, german) !== expected) wrong.push(`${before} to ${now}: ${changeText(change, german)}`);
  }
  expect(wrong).toEqual([]);
});

describe("the chart in words", () => {
  const textOf = (byDaysAgo: Record<number, number>) => chartText(chartOf(measured(byDaysAgo), TODAY, 31)!, addDays(TODAY, -30), TODAY, german);
  const PERIOD = "vom 26.\u00a0November 2026 bis 26.\u00a0Dezember 2026";

  test.each<[string, Record<number, number>, string]>([
    ["one measurement", { 0: 72 }, `1 Messung ${PERIOD}, 72.0 kg. Einen 7-Tage-Durchschnitt gibt es in diesem Zeitraum nicht.`],
    ["two of the same", { 0: 72, 1: 72 }, `2 Messungen ${PERIOD}, immer 72.0 kg. Einen 7-Tage-Durchschnitt gibt es in diesem Zeitraum nicht.`],
    ["one average", { 0: 72, 1: 72.3, 2: 72.6 }, `3 Messungen ${PERIOD}, zwischen 72.0 und 72.6 kg. Einen 7-Tage-Durchschnitt gibt es nur am 26.\u00a0Dezember: 72.3 kg.`],
    [
      "averages since the day before yesterday", { 0: 72.1, 1: 72.5, 2: 72.7, 3: 72.7, 4: 72.7 },
      `5 Messungen ${PERIOD}, zwischen 72.1 und 72.7 kg. Der 7-Tage-Durchschnitt liegt am 24.\u00a0Dezember bei 72.7 kg und am 26.\u00a0Dezember bei 72.5 kg.`,
    ],
    [
      "nothing for three weeks", { 22: 75, 23: 75.1, 24: 75.2, 25: 75.3 },
      `4 Messungen ${PERIOD}, zwischen 75.0 und 75.3 kg. Der 7-Tage-Durchschnitt liegt am 3.\u00a0Dezember bei 75.2 kg und am 8.\u00a0Dezember bei 75.1 kg.`,
    ],
  ])("%s", (_name, course, text) => {
    expect(textOf(course)).toBe(text);
  });

  test("says of which years the averages are if they are not from the same one", () => {
    const course = measured({ 0: 72.6, 1: 72.6, 2: 72.6, 362: 74.8, 363: 74.8, 364: 74.8 });
    expect(chartText(chartOf(course, TODAY, 365)!, addDays(TODAY, -364), TODAY, german)).toBe(
      "6 Messungen vom 27.\u00a0Dezember 2025 bis 26.\u00a0Dezember 2026, zwischen 72.6 und 74.8 kg. " +
        "Der 7-Tage-Durchschnitt liegt am 29.\u00a0Dezember 2025 bei 74.8 kg und am 26.\u00a0Dezember 2026 bei 72.6 kg.",
    );
  });

  test.each(LOCALES)("leaves no placeholder in %s", (locale) => {
    for (const kilos of [[72], [72, 72], [72, 73, 74], [72, 73, 74, 75]]) {
      const text = chartText(chartOf(measured({ ...kilos }), TODAY, 31)!, addDays(TODAY, -30), TODAY, { t: messages[locale], locale });
      expect(text).not.toMatch(/[{}]|undefined/);
    }
  });
});
