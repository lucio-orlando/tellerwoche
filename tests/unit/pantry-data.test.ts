import { describe, expect, test } from "vitest";
import { arrange, doubtText, findKnown, readGrams, stateOfStock, stepAmount, stockText, writeGrams } from "@/app/(app)/vorrat/pantry-data";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import type { PantryFood } from "@/server/pantry";

const de = { locale: "de-CH", t: messages["de-CH"] } as const;
const food = (name: string, more: Partial<PantryFood> = {}): PantryFood => ({
  id: name, name, section: "vorrat", tracking: "amount", regular: false, grams: 500, state: null, gramsPerPiece: null,
  isDoubtful: false, isEstimate: false, confirmedAt: "2026-12-26T12:00:00.000Z", ...more,
});
const simple = (name: string, state: PantryFood["state"], more: Partial<PantryFood> = {}) =>
  food(name, { tracking: "simple", section: "milch_eier", grams: 0, state, ...more });

describe("where a food stands", () => {
  test.each<[string, PantryFood, string]>([
    ["an amount", food("Reis"), "there"],
    ["an amount that somebody should check", food("Reis", { isDoubtful: true }), "there"],
    ["nothing left", food("Reis", { grams: 0 }), "gone"],
    ["less than a gram", food("Reis", { grams: 0.4 }), "gone"],
    ["more used than there was", food("Reis", { grams: 0, isDoubtful: true }), "unclear"],
    ["there or low", simple("Milch", "low"), "there"],
    ["empty", simple("Milch", "out"), "gone"],
    ["never entered", simple("Milch", null, { isDoubtful: true, confirmedAt: null }), "unclear"],
  ])("%s", (_name, item, state) => {
    expect(stateOfStock(item)).toBe(state);
  });
});

describe("the arrangement", () => {
  const foods = [
    food("Zucker"), food("Öl", { section: "gewuerze_oel" }), simple("Milch", "have"), food("Äpfel", { section: "gemuese_fruechte", grams: 0 }), food("Reis"),
    food("Linsen", { grams: 0, isDoubtful: true }),
  ];
  const sections = ["milch_eier", "gewuerze_oel", "vorrat", "gemuese_fruechte"] as const;
  const names = (list: PantryFood[]) => list.map(({ name }) => name);

  test("follows the shop and then the alphabet, with what is gone or unclear apart", () => {
    const { groups, unclear, gone } = arrange(foods, [...sections], new Map());
    expect(groups.map(({ section, foods }) => [section, names(foods)])).toEqual([
      ["milch_eier", ["Milch"]],
      ["gewuerze_oel", ["Öl"]],
      ["vorrat", ["Reis", "Zucker"]],
    ]);
    expect([names(unclear), names(gone)]).toEqual([["Linsen"], ["Äpfel"]]);
  });

  test("leaves what somebody has just set where it was, so that nothing jumps", () => {
    const { groups, gone } = arrange(foods, [...sections], new Map([["Äpfel", "there"], ["Reis", "gone"]] as const));
    expect(groups.at(-1)).toMatchObject({ section: "gemuese_fruechte", foods: [{ name: "Äpfel" }] });
    expect(names(gone)).toEqual(["Reis"]);
  });
});

describe("the search in what is known", () => {
  test("finds parts of names in every spelling, those that begin with it first", () => {
    const foods = [food("Vollreis"), food("Reis"), food("Rüebli"), food("Nüsse"), food("Crème fraîche")];
    const found = (search: string) => findKnown(foods, search).map(({ name }) => name);
    expect(found("reis")).toEqual(["Reis", "Vollreis"]);
    expect(found(" RUEB")).toEqual(["Rüebli"]);
    expect(found("rueb")).toEqual(["Rüebli"]);
    expect([found("nuss"), found("nuess"), found("nüss")]).toEqual([["Nüsse"], ["Nüsse"], ["Nüsse"]]);
    expect(found("creme fr")).toEqual(["Crème fraîche"]);
    expect(found("")).toEqual([]);
  });
});

describe("the stock in words", () => {
  test("says when it is only about right", () => {
    expect(stockText(food("Reis"), de)).toBe("500 g");
    expect(stockText(food("Reis", { isEstimate: true, grams: 1500 }), de)).toBe("ca. 1.5 kg");
    expect(stockText(food("Zwiebel", { isEstimate: true, grams: 200, gramsPerPiece: 100 }), de)).toBe("ca. 2 Stück (200 g)");
  });

  test("of nothing, of nobody knows, and of a simply tracked food", () => {
    expect(stockText(food("Reis", { grams: 0 }), de)).toBe("0 g");
    expect(stockText(food("Reis", { grams: 0, isDoubtful: true, isEstimate: true }), de)).toBe("unklar");
    expect(stockText(simple("Milch", "low"), de)).toBe("Knapp");
    expect(stockText(simple("Milch", null), de)).toBe("unklar");
  });

  test("never leaves a placeholder in any language", () => {
    for (const locale of LOCALES) {
      const text = stockText(food("Reis", { isEstimate: true }), { locale, t: messages[locale] });
      expect(text).toContain("500 g");
      expect(text).not.toMatch(/[{}]/);
    }
  });
});

describe("the amount in the field", () => {
  test("is short, and can be read back", () => {
    expect([0, 0.44, 7.25, 487.333, 1500].map((grams) => writeGrams(grams, "de-CH"))).toEqual(["0", "0.4", "7.3", "487", "1500"]);
    expect(writeGrams(7.25, "es")).toBe("7,3");
  });

  test("is read with a point, a comma, or groups of thousands", () => {
    expect(["250", " 7,5 ", "7.5", "1’500", "1'500", "1.500", "0"].map(readGrams)).toEqual([250, 7.5, 7.5, 1500, 1500, 1500, 0]);
    expect(["", "viel", "-3"].map(readGrams)).toEqual([Number.NaN, Number.NaN, Number.NaN]);
  });

  test("moves by whole pieces, or else by 100 g, and never below nothing", () => {
    expect([stepAmount(250, 1, null), stepAmount(250, -1, null), stepAmount(300, 1, null), stepAmount(40, -1, null)]).toEqual([300, 200, 400, 0]);
    expect([stepAmount(200, 1, 80), stepAmount(200, -1, 80), stepAmount(80, -1, 80), stepAmount(0, 1, 80)]).toEqual([240, 160, 0, 80]);
    expect(stepAmount(0, -1, null)).toBe(0);
    // Three times 0.1 is a little more than 0.3.
    expect(stepAmount(0.3, 1, 0.1)).toBe(0.4);
  });
});

describe("why somebody should look", () => {
  const now = new Date("2026-12-26T23:30:00Z");
  const why = (more: Partial<PantryFood>) => doubtText(food("Reis", more), de, now);

  test("counts the days by the calendar in Zurich", () => {
    expect(why({ isDoubtful: true, confirmedAt: "2026-12-18T12:00:00Z" })).toBe("Seit 9 Tagen nicht geprüft");
    expect(why({ isDoubtful: true, confirmedAt: "2026-12-26T22:30:00Z" })).toBe("Seit 1 Tag nicht geprüft");
  });

  test("names the other reasons, and none without a doubt", () => {
    expect(why({ isDoubtful: true, grams: 0 })).toBe("Gekocht wurde mehr, als eingetragen war");
    expect(why({ isDoubtful: true, grams: 0, confirmedAt: null })).toBe("Noch nicht eingetragen");
    expect(why({})).toBeNull();
  });
});
