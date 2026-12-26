import { describe, expect, test } from "vitest";
import { isBackedBy, readAmount, readLine } from "@/domain/ingredient-line";
import type { Unit } from "@/domain/units";

const one = (amount: number) => ({ min: amount, max: amount });

test.each([
  ["400", one(400)],
  ["1,5", one(1.5)],
  ["1.5", one(1.5)],
  ["½", one(0.5)],
  ["1½", one(1.5)],
  ["1 ½", one(1.5)],
  ["1/2", one(0.5)],
  ["1 1/2", one(1.5)],
  ["1’000", one(1000)],
  ["1'000", one(1000)],
  ["2-3", { min: 2, max: 3 }],
  ["2 – 3", { min: 2, max: 3 }],
  ["2 bis 3", { min: 2, max: 3 }],
  ["½-1", { min: 0.5, max: 1 }],
  [" 4 ", one(4)],
])("%j is an amount", (typed, amount) => expect(readAmount(typed)).toEqual(amount));

test("an empty field is no amount, and that is fine", () => {
  expect(readAmount("  ")).toBeNull();
});

test.each(["viel", "0", "-1", "3-2", "1/0", "1.000", "1,234", "1e3", "2 x 3", "1 2", "100001", "1'00", "2-"])(
  "%j is a mistake",
  (typed) => expect(readAmount(typed)).toBeUndefined(),
);

describe("a line as it stands in a recipe", () => {
  test.each<[string, number | [number, number] | null, Unit | null, string]>([
    ["400 g Mehl", 400, "g", "Mehl"],
    ["400g Pouletbrust, in Streifen", 400, "g", "Pouletbrust"],
    ["1½ dl Rahm", 1.5, "dl", "Rahm"],
    ["2–3 Zwiebeln, fein gehackt", [2, 3], null, "Zwiebeln"],
    ["1 Bund Petersilie", 1, "bund", "Petersilie"],
    ["1 Dose (400 g) gehackte Tomaten", 1, "dose", "gehackte Tomaten"],
    ["2 EL Olivenöl", 2, "el", "Olivenöl"],
    ["2 cloves garlic, minced", 2, "zehe", "garlic"],
    ["1 cucharadita de comino", 1, "tl", "comino"],
    ["ca. 2 kg Kartoffeln", 2, "kg", "Kartoffeln"],
    ["½ Bund Schnittlauch (oder mehr)", 0.5, "bund", "Schnittlauch"],
    ["1 Prise Salz", 1, "prise", "Salz"],
    ["2 Eier", 2, null, "Eier"],
    // No unit of ours, so the amount would be wrong as a number of pieces.
    ["2 cups flour", null, null, "flour"],
    ["8 oz cream cheese", null, null, "cream cheese"],
    ["1 Tasse Reis", null, null, "Reis"],
    // An amount that is not certain is none.
    ["1.000 g Mehl", null, null, "1.000 g Mehl"],
    ["Salz und Pfeffer", null, null, "Salz und Pfeffer"],
    ["Saft von 1 Zitrone", null, null, "Saft von 1 Zitrone"],
    ["Glace", null, null, "Glace"],
    ["3 Gläser Wasser", null, null, "Wasser"],
    ["2 Knollensellerie", 2, null, "Knollensellerie"],
    ["500 g", 500, "g", ""],
  ])("%j", (line, amount, unit, name) => {
    const [min, max] = [amount].flat();
    expect(readLine(line)).toEqual({ quantity: amount === null ? null : { min, max: max ?? min }, unit, name });
  });

  test("long lines are quick", () => {
    const start = performance.now();
    for (const part of ["1", "1 ", "1/", "½", "(", "a", " ", "1 bis ", "-"]) {
      readLine(part.repeat(200_000));
      readAmount(part.repeat(200_000));
      isBackedBy(part.repeat(200_000), { quantity: one(1), unit: "g", foodName: "Mehl" });
    }
    expect(performance.now() - start).toBeLessThan(15_000);
  }, 60_000);
});

describe("what somebody else read in a line is certain only if the line says so", () => {
  const read = (quantity: ReturnType<typeof readAmount>, unit: Unit | null, foodName: string) => ({
    quantity: quantity ?? null, unit, foodName,
  });
  test.each([
    ["400 g Mehl", read(one(400), "g", "Mehl")],
    ["2–3 Zwiebeln, fein gehackt", read({ min: 2, max: 3 }, "stueck", "Zwiebel")],
    ["1½ dl Rahm", read(one(1.5), "dl", "Rahm")],
    ["3 Äpfel", read(one(3), null, "Apfel")],
    ["Saft von 1 Zitrone", read(one(1), null, "Zitrone")],
    ["Butter für die Form", read(null, null, "Butter")],
    ["Rote Peperoni, 2 Stück", read(one(2), "stueck", "rote Peperoni")],
  ])("%j backs %j", (line, parts) => expect(isBackedBy(line, parts)).toBe(true));

  test.each([
    ["another amount", "400 g Mehl", read(one(4000), "g", "Mehl")],
    ["another unit", "400 g Mehl", read(one(400), "kg", "Mehl")],
    ["another food", "400 g Mehl", read(one(400), "g", "Zucker")],
    ["a food inside another word", "200 g Reis", read(one(200), "g", "Ei")],
    ["the beginning of another food", "1 Butternusskürbis", read(one(1), null, "Butter")],
    ["a translation", "2 cloves garlic", read(one(2), "zehe", "Knoblauch")],
    ["a converted measure", "2 cups Mehl", read(one(5), "dl", "Mehl")],
    ["no amount although there is one", "400 g Mehl", read(null, null, "Mehl")],
    ["half of a range", "2-3 Zwiebeln", read(one(2), null, "Zwiebel")],
  ])("not %s", (_name, line, parts) => expect(isBackedBy(line, parts)).toBe(false));
});
