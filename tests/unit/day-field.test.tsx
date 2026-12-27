import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { I18nProvider } from "@/i18n/client";
import { messages } from "@/messages";
import { DayField } from "@/ui/day-field";

/** A Wednesday, in a week from Monday the 21st to Sunday the 27th. */
const TODAY = "2026-12-23";
const t = messages.en;

function days(field: Partial<Parameters<typeof DayField>[0]>) {
  const html = renderToStaticMarkup(
    <I18nProvider locale="en" t={t}>
      <DayField date="2026-12-26" today={TODAY} isPossible={(date) => date >= TODAY} onChange={() => {}} {...field} />
    </I18nProvider>,
  );
  return html.split("<label").slice(1);
}

/** The number of the weekday whose colours a day has, Monday being 0, or null without any. */
const colourOf = (day: string) => day.match(/data-day="(\d)"/)?.[1] ?? null;

test("only the chosen day has its colour", () => {
  expect(days({}).map(colourOf)).toEqual([null, null, null, null, null, "5", null]);
});

test("for the last day of a list, all days from today to it are filled", () => {
  expect(days({ isRange: true }).map(colourOf)).toEqual([null, null, "2", "3", "4", "5", null]);
});

test("in the week after today, a range begins on its Monday", () => {
  expect(days({ isRange: true, date: "2026-12-30" }).map(colourOf)).toEqual(["0", "1", "2", null, null, null, null]);
});

test("a planned day says so, and a day that cannot be chosen is no way on", () => {
  const all = days({ planned: ["2026-12-24"] });
  expect(all.map((day) => day.includes(t.plan.planned))).toEqual([false, false, false, true, false, false, false]);
  expect(all.map((day) => day.includes('disabled=""'))).toEqual([true, true, false, false, false, false, false]);
});
