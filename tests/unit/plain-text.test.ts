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
  ["a number without a step", "Tee\nZutaten\n1 Beutel Tee\nZubereitung\n1. Aufgiessen.\n2.", null, ["1 Beutel Tee"], ["Aufgiessen."]],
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

describe("a text from a chat or a post", () => {
  test("with little pictures in front of its lines", () => {
    const text = `🍞 Bauernbrot 🍞
      Unser Liebling ❤️
      🛒 Zutaten:
      🔸 500 g Mehl
      ▪️ 3 dl Wasser
      ☐ 🧂 Salz
      👩‍🍳 Zubereitung:
      1️⃣ Kneten
      👉🏽 2️⃣ Zugedeckt gehen lassen
      1️⃣0️⃣. Backen 🔥`;
    expect(readPlainText(text)).toMatchObject({
      title: "Bauernbrot 🍞",
      ingredientLines: ["500 g Mehl", "3 dl Wasser", "Salz"],
      steps: ["Kneten", "Zugedeckt gehen lassen", "Backen 🔥"],
    });
  });

  test("without headings, a number in a picture starts the steps too", () => {
    expect(readPlainText("Brot\n🔸 500 g Mehl\n🔸 Salz\n1️⃣ Kneten\n2️⃣ Backen")).toMatchObject({
      ingredientLines: ["500 g Mehl", "Salz"], steps: ["Kneten", "Backen"],
    });
  });

  test.each([
    ["*Zutaten*", "*Zubereitung*"], ["**Zutaten:**", "**Zubereitung:**"], ["_Zutaten_", "_Zubereitung_"],
    ["🛒 *Zutaten:*", "*👩‍🍳 Zubereitung*"], ["*Zutaten* für 4", "*Zubereitung* (30 Minuten)"],
  ])("with bold headings: %s", (ingredients, steps) => {
    expect(readPlainText(`*Brot*\n${ingredients}\n*500 g* Mehl\n*Salz*\n${steps}\nKneten`)).toMatchObject({
      title: "Brot", ingredientLines: ["500 g Mehl", "Salz"], steps: ["Kneten"],
    });
  });

  test("with bold words behind a bullet or a number, as an AI writes them", () => {
    const text = "**Brot**\n- **500 g** Mehl\n* **Salz**, nach Geschmack\n- 3 dl **lauwarmes** Wasser\n1. **Kneten:** 10 Minuten\n2. Im **heissen** Ofen **backen**";
    expect(readPlainText(text)).toMatchObject({
      title: "Brot",
      ingredientLines: ["500 g Mehl", "Salz, nach Geschmack", "3 dl lauwarmes Wasser"],
      steps: ["Kneten: 10 Minuten", "Im heissen Ofen backen"],
    });
  });

  test.each([
    "500 g Mehl**", "2 ** 250 g Mehl", "500 g Mehl*", "7up", "1001-Nacht-Gewürz", "5-Korn-Flocken", "2 * 250 g Mehl", "1 Prise Salz ❤️", "2 Eier (Grösse *M*)", "Coca-Cola®",
  ])("leaves %j as it is", (line) => {
    expect(readPlainText(`Brot\nZutaten\n${line}\nZubereitung\nKneten`)?.ingredientLines).toEqual([line]);
  });

  test("still takes a star in front of a line for a bullet", () => {
    expect(readPlainText("Brot\n* 500 g Mehl\n* Salz\n*Hefe\n* oder Dinkelmehl*")?.ingredientLines).toEqual(["500 g Mehl", "Salz", "Hefe", "oder Dinkelmehl*"]);
  });

  test("is read quickly, however many signs it has", () => {
    const started = performance.now();
    for (const sign of ["*", "**a", "_", "🔸", "1️⃣", "*a", "🔸 "]) readPlainText(`${sign.repeat(30_000)}\nZutaten\n1 Ei`);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("the servings", () => {
  const servingsOf = (intro: string, heading = "Zutaten") => readPlainText(`Lauchwähe\n${intro}\n${heading}\n500 g Lauch`)?.servings;
  test.each([
    ["a rating above the number of ratings", "4.5\n128 Bewertungen"],
    ["a bare number", "4"],
    ["people who cooked it", "8 Personen haben das gekocht"],
    ["comments", "12 Kommentare\n5 Sterne"],
    ["too much for some", "Für 2 Personen zu viel"],
    ["enough for some", "War für 6 Personen mehr als genug, sehr fein!"],
    ["too little for some", "Für 4 Portionen viel zu wenig"],
    ["too much for some, in English", "Way too much, for 2 people it was too much"],
    ["too much for some, in Spanish", "Para 2 personas es demasiado"],
    ["a time", "Zubereitungszeit: 35 Minuten"],
  ])("are not %s", (_name, intro) => expect(servingsOf(intro)).toBeNull());

  test.each([
    ["Für 4 Personen", 4], ["Portionen: 6", 6], ["Serves 4", 4], ["Rezept für 4 Personen, ganz einfach.", 4], ["4 raciones", 4],
    ["Für 4 Personen. Nicht zu viel Salz nehmen!", 4],
  ])("are read in %j", (intro, count) => expect(servingsOf(intro)).toBe(count));

  test("stand best in the heading of the ingredients", () => {
    expect(servingsOf("Für 12 Personen\n4.5", "Zutaten für 4 Personen")).toBe(4);
  });
  test("can stand between the heading and the list, and are no ingredient", () => {
    expect(readPlainText("Tee\nZutaten\nFür 2 Personen\n5 dl Wasser")).toMatchObject({ servings: 2, ingredientLines: ["5 dl Wasser"] });
  });
});

test("without headings, facts about the recipe are no ingredients", () => {
  const text = "Omelette\n4.8\n35 Bewertungen\n10 Minuten\n350 kcal\n3 Eier\n8 oz butter\nBraten bis sie fest ist, dann sofort servieren.";
  expect(readPlainText(text)).toMatchObject({ ingredientLines: ["3 Eier", "8 oz butter"] });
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
