import { describe, expect, test } from "vitest";
import { isFaithful, languagesFor, shownIn, textsOf, wantedFor } from "@/domain/translation";

describe("a faithful translation", () => {
  test.each([
    ["250 g Rüebli, fein gerieben", "250 g carrots, finely grated"],
    ["1½ EL Olivenöl", "1 1/2 tbsp olive oil"],
    ["1,5 dl Rahm", "1.5 dl cream"],
    ["1'000 g Mehl", "1000 g de harina"],
    ["1.000 g Mehl", "1,000 g flour"],
    ["½ TL Salz", "0,5 cucharaditas de sal"],
    ["1 gestrichener TL Zimt", "1 cucharadita rasa de canela"],
    ["2–3 Knoblauchzehen", "2-3 cloves of garlic"],
    ["Bei 180 °C 30–35 Min. backen.", "Bake for 30–35 min at 180 °C."],
    ["Mehl Typ 550", "Flour type 550"],
    ["Salz und Pfeffer", "Sal y pimienta"],
    ["2 Dosen Tomaten (à 400 g)", "2 latas de tomate (de 400 g)"],
    ["8 oz cheddar", "8 oz de cheddar"],
    ["Bei 180 Grad etwa 1 Std. backen", "Bake at 180 °C for about 1 hour"],
    ["Zwischen 5 und 10 Minuten", "Between 5 and 10 minutes"],
    ["Nach 10 Min. 2 EL Öl dazugeben", "Add 2 tbsp of oil after 10 min"],
    ["200 g Mehl mit 100 ml Milch", "200 g de harina con 100 ml de leche"],
    ["Zwei Esslöffel Öl", "Two tablespoons of oil"],
  ])("%s: %s", (original, translated) => {
    expect(isFaithful(original, translated)).toBe(true);
  });

  test.each([
    ["250 g Rüebli", "25 g carrots", "another number"],
    ["250 g Rüebli", "carrots", "no number"],
    ["Rüebli", "2 carrots", "one that nobody has written"],
    ["2 EL Öl und 2 EL Essig", "2 tbsp oil and vinegar", "one of two"],
    ["3 EL Sojasauce", "3 tsp soy sauce", "teaspoons for tablespoons"],
    ["200 g Mehl", "200 ml flour", "another unit"],
    ["200 g Mehl", "200 oz flour", "a unit with another weight"],
    ["1 Pfund Mehl", "1 pound flour", "a pound that is lighter"],
    ["1 EL Öl und 2 TL Salz", "2 tbsp oil and 1 tsp salt", "two amounts that are mixed up"],
    ["200 g Mehl mit 100 ml Milch", "100 g flour with 200 ml milk", "two weights that are mixed up"],
    ["100 g Butter und 200 g Mehl", "200 g butter and 100 g flour", "two of one measure that are mixed up"],
    ["Bei 180 °C backen", "Bake at 180 °F", "Fahrenheit"],
    ["30 Minuten kochen", "Cook for 30 hours", "hours for minutes"],
    ["2 Tage ziehen lassen", "Leave for 2 hours", "hours for days"],
    ["Salz", "", "nothing"],
    ["Salz", "Salt ".repeat(40), "a story"],
  ])("%s is not %s: %s", (original, translated) => {
    expect(isFaithful(original, translated)).toBe(false);
  });
});

const recipe = {
  title: "Rüeblikuchen",
  steps: ["Die Eier mit dem Zucker rühren.", "In die Form füllen und backen."],
  lines: ["5 Eier", "250 g Zucker", "5 Eier"],
};

describe("the texts of a recipe", () => {
  test("are its title, lines and steps, each of them once", () => {
    expect(textsOf(recipe)).toEqual(["Rüeblikuchen", "5 Eier", "250 g Zucker", "Die Eier mit dem Zucker rühren.", "In die Form füllen und backen."]);
  });

  const ALL = textsOf(recipe);
  const inEnglish = { Rüeblikuchen: "Carrot cake", "5 Eier": "5 eggs", "In die Form füllen und backen.": "Pour into the tin and bake.", Alt: "Old" };
  const LACKING = ["250 g Zucker", "Die Eier mit dem Zucker rühren."];

  test("are wanted in all languages together, and later only what has changed", () => {
    expect(wantedFor(recipe, ["en", "es"], {})).toEqual([{ texts: ALL, languages: ["en", "es"] }]);
    expect(wantedFor(recipe, ["en", "es"], { en: inEnglish, es: inEnglish })).toEqual([{ texts: LACKING, languages: ["en", "es"] }]);
    // A language that was added later.
    expect(wantedFor(recipe, ["en", "es"], { en: inEnglish })).toEqual([{ texts: LACKING, languages: ["en"] }, { texts: ALL, languages: ["es"] }]);
    const complete = Object.fromEntries(ALL.map((text) => [text, text]));
    expect(wantedFor(recipe, ["de-CH", "en"], { en: complete })).toEqual([]);
  });

  test("can be names that every object has", () => {
    const odd = { title: "constructor", steps: [], lines: ["toString"] };
    expect(wantedFor(odd, ["en"], { en: {} })).toEqual([{ texts: ["constructor", "toString"], languages: ["en"] }]);
  });

  test("are translated into the languages of the household but their own", () => {
    expect(languagesFor(recipe, ["de-CH", "es"])).toEqual(["es"]);
    expect(languagesFor(recipe, [])).toEqual([]);
    expect(languagesFor({ title: "Pizza", steps: [], lines: [] }, ["de-CH", "es"])).toEqual(["de-CH", "es"]);
  });
});

describe("what somebody sees", () => {
  const texts = { Rüeblikuchen: "Carrot cake", "5 Eier": "5 Eier", constructor: "builder" };

  test("is the translation, or the original with its own language", () => {
    const show = shownIn(recipe, "en", texts);
    // Without a language, it is that of the page.
    expect(show("Rüeblikuchen")).toEqual({ text: "Carrot cake" });
    expect(show("5 Eier")).toEqual({ text: "5 Eier", lang: "de" });
    expect(show("250 g Zucker")).toEqual({ text: "250 g Zucker", lang: "de" });
    expect(show("toString")).toEqual({ text: "toString", lang: "de" });
  });

  test("is always the original for whoever reads that language", () => {
    expect(shownIn(recipe, "de-CH", { Rüeblikuchen: "Karottentorte" })("Rüeblikuchen")).toEqual({ text: "Rüeblikuchen" });
  });

  test("is also translated if nobody can tell the language of the original, which then has no mark", () => {
    const pizza = { title: "Pizza", steps: ["Gut mischen."], lines: [] };
    expect(shownIn(pizza, "es", null)("Pizza")).toEqual({ text: "Pizza" });
    const show = shownIn(pizza, "es", { Pizza: "Pizza", "Gut mischen.": "Mezclar bien." });
    expect(show("Pizza")).toEqual({ text: "Pizza" });
    expect(show("Gut mischen.")).toEqual({ text: "Mezclar bien." });
  });
});
