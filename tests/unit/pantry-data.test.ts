import { describe, expect, test } from "vitest";
import {
  arrange, doubtText, failureText, findKnown, problemOf, stateOfStock, stepAmount, stockText, withAnswers, withoutBreaks,
  writeGrams, writeWeight,
} from "@/app/(app)/vorrat/pantry-data";
import { readGrams } from "@/forms/typed-number";
import type { Said } from "@/app/(app)/vorrat/stock-store";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import type { PantryDetails, PantryFood } from "@/server/pantry";

const de = { locale: "de-CH", t: messages["de-CH"] } as const;
const food = (name: string, more: Partial<PantryFood> = {}): PantryFood => ({
  id: name, name, fullName: null, section: "vorrat", tracking: "amount", regular: false, grams: 500, state: null, gramsPerPiece: null, isCounted: false,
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
    ["there without an amount", simple("Milch", "have"), "there"],
    ["low", simple("Milch", "low"), "low"],
    ["low, but not checked for long", simple("Milch", "low", { isDoubtful: true }), "low"],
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

  test("puts what runs out first, and not into its section as well", () => {
    const { low, groups } = arrange([...foods, simple("Eier", "low"), simple("Bananen", "low", { section: "gemuese_fruechte" })], [...sections], new Map());
    expect(names(low)).toEqual(["Eier", "Bananen"]);
    expect(groups.flatMap(({ foods }) => names(foods))).toEqual(["Milch", "Öl", "Reis", "Zucker"]);
  });

  test("leaves what runs out where it was until the page is opened again, also once it is there", () => {
    const bought = [simple("Eier", "have"), simple("Milch", "have")];
    const before = arrange(bought, [...sections], new Map([["Eier", "low"]] as const));
    expect([names(before.low), before.groups.map(({ foods }) => names(foods))]).toEqual([["Eier"], [["Milch"]]]);
    const after = arrange(bought, [...sections], new Map());
    expect([names(after.low), after.groups.map(({ foods }) => names(foods))]).toEqual([[], [["Eier", "Milch"]]]);
  });
});

describe("answers of the server", () => {
  const change = {} as PantryDetails["changes"][number];
  const at = (time: string, item: PantryFood, changes = [change]) => ({ ...item, readAt: `2026-12-26T${time}.000Z`, changes }) satisfies PantryDetails;
  const page = "2026-12-26T12:00:00.000Z";
  const known = (...answers: PantryDetails[]) =>
    withAnswers([food("Reis"), simple("Milch", "low")], page, new Map(answers.map((one) => [one.id, one])));

  test("count from when the page was read, and bring foods that it does not know", () => {
    expect(known(at("12:00:01", simple("Milch", "out")), at("12:00:02", food("Mehl")))).toMatchObject([{ name: "Reis" }, { name: "Milch", state: "out" }, { name: "Mehl" }]);
  });

  test("do not bring a food that was only opened", () => {
    expect(known(at("12:00:02", food("Mehl"), []), at("12:00:03", simple("Milch", null), []))).toMatchObject([{ name: "Reis" }, { name: "Milch", state: null }]);
  });

  test("give way to a page that was read later", () => {
    expect(known(at("11:59:59", simple("Milch", "out")), at("11:00:00", food("Mehl")))).toMatchObject([{ name: "Reis" }, { name: "Milch", state: "low" }]);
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

  test("is wrong without a number, or above ten tons", () => {
    expect(["0", "250", "10000 kg"].map(problemOf)).toEqual([null, null, null]);
    expect(["", "-1", "viel", "10001 kg", "99999999"].map(problemOf)).toEqual(["wrong", "wrong", "wrong", "tooMuch", "tooMuch"]);
  });

  const step = (grams: number, direction: 1 | -1, gramsPerPiece: number | null = null, isCounted = false) =>
    stepAmount(grams, direction, { gramsPerPiece, isCounted });

  test("moves by whole pieces, or else by 100 g, and never below nothing", () => {
    expect([step(250, 1), step(250, -1), step(300, 1), step(40, -1), step(0, -1)]).toEqual([300, 200, 400, 0, 0]);
    expect([step(200, 1, 80), step(200, -1, 80), step(80, -1, 80), step(0, 1, 80), step(10, -1, 80)]).toEqual([240, 160, 0, 80, 0]);
    // Three times 0.1 is a little more than 0.3.
    expect(step(0.3, 1, 0.1)).toBe(0.4);
  });

  test("goes on from the number of pieces that is shown", () => {
    // 7.5 and 2.9 potatoes read as 8 and 3.
    expect([step(900, 1, 120), step(900, -1, 120), step(348, 1, 120)]).toEqual([1080, 840, 480]);
  });

  test("goes by weight where only that is shown, and by pieces again below", () => {
    expect([step(1500, 1, 120), step(1500, -1, 120), step(1400, -1, 120), step(1440, 1, 120)]).toEqual([1600, 1400, 1320, 1500]);
    expect([step(990, 1, 55, true), step(660, 1, 55, true)]).toEqual([1045, 715]);
  });
});

test("a number stays with its unit where a line ends", () => {
  expect(withoutBreaks("ca. 11 Stück (1.2 kg)")).toBe("ca. 11 Stück (1.2\u00a0kg)");
  expect(withoutBreaks("2 × 500 g")).toBe("2\u00a0×\u00a0500\u00a0g");
});

test("what was refused can be said again, in the way it was said", () => {
  const refused = (said: Said) => failureText({ food: { id: "reis", name: "Reis" }, said, error: "stockChanged" }, de);
  expect(refused({ state: "out", seenAt: null })).toMatch(/Stimmt sie trotzdem, tipp nochmals\.$/);
  expect(refused({ grams: 300, seen: 500, seenAt: null })).toMatch(/Stimmt sie trotzdem, trag sie neu ein\.$/);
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

test("the weight of a package stays the same when it is written and read again", () => {
  for (const grams of [0.1, 2.5, 12.5, 99.75, 500, 1500, 50_000]) {
    for (const locale of ["de-CH", "en", "es"] as const) expect(readGrams(writeWeight(grams, locale))).toBe(grams);
  }
});
