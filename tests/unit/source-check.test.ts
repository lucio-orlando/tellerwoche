import { describe, expect, test } from "vitest";
import { areServingsStated, compareWithSource } from "@/server/import/source-check";

const SOURCE = `Lauchwähe
Zutaten für 4 Personen
▢ 500 g  Lauch, in Ringen
▢ 2 x 250 g Mehl
3 Eier
1½ dl Rahm
Salz
400 g
Feta
Zubereitung
Den Lauch mit 1 EL Butter dünsten.`;
const check = (...lines: string[]) => {
  const { doubted, missing } = compareWithSource(lines, SOURCE);
  return { doubted: [...doubted].map((index) => lines[index]), missing: missing.map(({ line }) => line) };
};
const ALL = ["500 g Lauch, in Ringen", "2 x 250 g Mehl", "3 Eier", "1½ dl Rahm", "Salz", "400 g Feta"];

test("a faithful copy is not doubted, whatever its spaces, case and bullets", () => {
  expect(check(...ALL)).toEqual({ doubted: [], missing: [] });
  expect(check("- 500g lauch in ringen", "2 X 250g  Mehl", "3 Eier", "1 ½ dl Rahm", "• Salz", "400 g Feta").doubted).toEqual([]);
});

describe("a line is doubted", () => {
  test.each([
    ["with another amount", "5 Eier"],
    ["if it is invented", "2 EL Zucker"],
    ["if its amount was cut", "250 g Mehl"],
    ["if its end was cut", "500 g Lauch"],
    ["with a part of a number", "½ dl Rahm"],
    ["if it is only a part of a word", "2 dl Rah"],
    ["if it stands in the steps", "1 EL Butter"],
    ["without any words", "–"],
  ])("%s", (_name, line) => expect(check(line).doubted).toEqual([line]));
});

describe("lines that the AI left out", () => {
  test("come back with their place", () => {
    const lines = ["500 g Lauch, in Ringen", "Salz"];
    const { missing } = compareWithSource(lines, SOURCE);
    expect(missing).toEqual([
      { before: 1, line: "2 x 250 g Mehl" },
      { before: 1, line: "3 Eier" },
      { before: 1, line: "1½ dl Rahm" },
    ]);
  });
  test("are also found at both ends of the list", () => {
    expect(compareWithSource(["3 Eier"], "Kuchen\nZutaten\n200 g Mehl\n3 Eier\n2 dl Milch\n35 Minuten backen")).toMatchObject({
      missing: [{ before: 0, line: "200 g Mehl" }, { before: 1, line: "2 dl Milch" }],
    });
  });
  test("are not those that the AI has put in other words", () => {
    expect(check(...ALL.with(1, "500 g Mehl"))).toEqual({ doubted: ["500 g Mehl"], missing: [] });
  });
  test("are none if nothing of the list was found", () => {
    expect(check("Etwas ganz anderes").missing).toEqual([]);
  });
});

test.each<[number, string, boolean]>([
  [4, "Zutaten für 4 Personen", true],
  [4, "Serves 4", true],
  [4, "4 Bewertungen", false],
  [8, "8 Personen haben das gekocht", false],
  [4, "4", false],
  [4, "Zutaten für 2 Personen", false],
  [4, "Für 4 Personen\nIch habe es für 8 Personen gekocht", false],
  [4, "", false],
])("%s servings are stated in %j: %s", (servings, text, isStated) => {
  expect(areServingsStated(servings, text)).toBe(isStated);
});

test("a page full of the same word is quick", () => {
  const start = performance.now();
  compareWithSource(Array(200).fill("a ".repeat(250)), "a ".repeat(20_000));
  compareWithSource(["1 Ei"], "1 Ei\n".repeat(8_000));
  expect(performance.now() - start).toBeLessThan(2_000);
});
