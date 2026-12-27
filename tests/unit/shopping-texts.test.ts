import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { rowsOf } from "@/app/(app)/einkauf/rows";
import { doubtText, plannedText } from "@/app/(app)/einkauf/texts";
import { messages } from "@/messages";
import type { ListItem } from "@/server/shopping";
import { itemOf } from "./shopping-items";

const de = { locale: "de-CH", t: messages["de-CH"] } as const;
const row = (more: Partial<ListItem> = {}) => rowsOf([itemOf("Banane", more)])[0]!;

test("the amount of a food that is only there or not says that it is about right", () => {
  const banana = [{ unit: "stueck", grams: 120 }] as const;
  expect(plannedText(row({ grams: null, plannedGrams: 200 }), de)).toBe("ca. 200\u00a0g");
  expect(plannedText(row({ grams: null, plannedGrams: 120, portions: [...banana] }), de)).toBe("ca. 1\u00a0Stück");
  expect(plannedText(row({ grams: null }), de)).toBeNull();
});

describe("what may still be at home", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-30T10:00:00Z") }));
  afterEach(() => vi.useRealTimers());
  const atHome = { grams: 600, state: null, doubtful: true, confirmedAt: "2026-12-21T10:00:00Z" } as const;
  const portions: ListItem["portions"] = [{ unit: "stueck", grams: 120 }];

  test("is explained with the amount and the day on which somebody has seen it", () => {
    expect(doubtText(row({ atHome, portions }), de)).toBe(
      "Vielleicht sind zu Hause noch ca. 5\u00a0Stück (600\u00a0g). Sicher ist das nicht, darum steht alles auf der Liste. Zuletzt gesehen vor 9 Tagen.",
    );
  });

  test("is explained without an amount as well, with words for today and yesterday, and with what has used it since", () => {
    const says = (confirmedAt: string, isUsed?: true, language: Parameters<typeof doubtText>[1] = de) =>
      doubtText(row({ atHome: { grams: 0, state: "have", doubtful: true, confirmedAt, isUsed } }), language);
    const why = "Vielleicht ist zu Hause noch etwas davon da. Sicher ist das nicht, darum steht es auf der Liste.";
    expect(says("2026-12-30T08:00:00Z")).toBe(`${why} Zuletzt heute gesehen.`);
    expect(says("2026-12-29T08:00:00Z")).toBe(`${why} Zuletzt gestern gesehen.`);
    expect(says("2026-12-28T08:00:00Z")).toBe(`${why} Zuletzt gesehen vor 2 Tagen.`);
    expect(says("2026-12-30T08:00:00Z", true)).toBe(`${why} Zuletzt heute gesehen. Seither wurde etwas davon gebraucht.`);
    expect(says("2026-12-27T08:00:00Z", true)).toBe(`${why} Zuletzt gesehen vor 3 Tagen. Seither wurde etwas davon gebraucht.`);
    expect(says("2026-12-29T08:00:00Z", true, { locale: "en", t: messages.en })).toMatch(/ Last seen yesterday\. Some of it has been used since\.$/);
    expect(says("2026-12-30T08:00:00Z", true, { locale: "es", t: messages.es })).toMatch(/ Visto por última vez hoy\. Desde entonces se ha usado algo\.$/);
  });

  test("is nothing if nobody doubts it, or if it is gone", () => {
    expect(doubtText(row(), de)).toBeNull();
    expect(doubtText(row({ atHome: { ...atHome, doubtful: false } }), de)).toBeNull();
    expect(doubtText(row({ atHome: { ...atHome, grams: 0 } }), de)).toBeNull();
  });
});
