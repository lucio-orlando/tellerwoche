import { describe, expect, test } from "vitest";
import { readPlainText } from "@/server/import/plain-text";

test("a recipe with headings, as copied from a page", () => {
  const text = `Lauchwähe
    Schnell gemacht und gut für den nächsten Tag.
    Zutaten für 4 Personen:

    • 500 g Lauch, in Ringen
    • 2 dl Rahm
    Salz <nach Belieben>
    Zubereitung
    1. Lauch waschen.
    2) Mit 2 dl Rahm mischen und 35 Minuten backen.`;
  expect(readPlainText(text)).toEqual({
    title: "Lauchwähe",
    servings: 4,
    ingredientLines: ["500 g Lauch, in Ringen", "2 dl Rahm", "Salz <nach Belieben>"],
    steps: ["Lauch waschen.", "Mit 2 dl Rahm mischen und 35 Minuten backen."],
    imageUrl: null,
  });
});

test.each([
  ["English", "Oats\nServes 2\nIngredients\n50 g oats\nInstructions\nStir.", 2, ["50 g oats"], ["Stir."]],
  ["Spanish", "Sopa\nIngredientes (3 personas)\n1 cebolla\nPreparación:\nCocer.", 3, ["1 cebolla"], ["Cocer."]],
  ["steps first", "Tee\nZubereitung\nAufgiessen.\nZutaten\n1 Beutel Tee", null, ["1 Beutel Tee"], ["Aufgiessen."]],
  ["no heading for the steps", "Tee\nZutaten\n1 Beutel Tee\nWasser\n1. Kochen.\n2. Trinken.", null, ["1 Beutel Tee", "Wasser"], ["Kochen.", "Trinken."]],
  [
    "no headings at all",
    "Omelette\n3 Eier\n1 EL Butter\nSalz\nDie Eier verquirlen und in der heissen Butter stocken lassen.",
    null,
    ["3 Eier", "1 EL Butter", "Salz"],
    ["Die Eier verquirlen und in der heissen Butter stocken lassen."],
  ],
  ["only a heading for the steps", "Omelette\nFür 2 Personen\n3 Eier\nSalz\nZubereitung\nBraten.", 2, ["3 Eier", "Salz"], ["Braten."]],
])("%s", (_name, text, servings, ingredientLines, steps) => {
  expect(readPlainText(text)).toMatchObject({ servings, ingredientLines, steps });
});

describe("the title", () => {
  test.each([
    ["Zutaten\n3 Eier", ""],
    ["3 Eier\n1 EL Butter", ""],
    [`${"lang ".repeat(100)}\nZutaten\n3 Eier`, "lang ".repeat(40)],
  ])("of %j", (text, title) => expect(readPlainText(text)?.title).toBe(title));
});

test.each(["", "Hallo", "Ein Text über das Kochen.\nOhne ein Rezept.", "Zutaten\nZubereitung\nKochen."])(
  "%j holds no ingredients",
  (text) => expect(readPlainText(text)).toBeNull(),
);

test("at most 200 ingredients of 500 characters", () => {
  const recipe = readPlainText(`Viel\nZutaten\n${`1 Ei ${"x".repeat(600)}\n`.repeat(300)}`)!;
  expect(recipe.ingredientLines).toHaveLength(200);
  expect(recipe.ingredientLines[0]).toHaveLength(500);
});
