import { describe, expect, test } from "vitest";
import { languagesFor, shownIn, textsOf, wantedFor } from "@/domain/translation";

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
