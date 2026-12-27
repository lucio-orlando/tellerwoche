import { describe, expect, test } from "vitest";
import { languageOfTexts } from "@/domain/recipe-language";

const GERMAN = ["Rüeblikuchen", "250 g Rüebli, fein gerieben", "5 Eier", "Die Eier mit dem Zucker schaumig rühren.", "Rüebli und Mandeln dazugeben, in die Form füllen und backen."];
const ENGLISH = ["Carrot cake", "250 g carrots, finely grated", "5 eggs", "Beat the eggs with the sugar until fluffy.", "Add the carrots and almonds, pour into the tin and bake."];
const SPANISH = ["Tarta de zanahoria", "250 g de zanahorias ralladas", "5 huevos", "Batir los huevos con el azúcar hasta que espumen.", "Añadir las zanahorias y las almendras, verter en el molde y hornear."];

describe("the language of a recipe", () => {
  test.each([["de-CH", GERMAN], ["en", ENGLISH], ["es", SPANISH]] as const)("is %s by its small words", (language, texts) => {
    expect(languageOfTexts([...texts])).toBe(language);
    // Also without its steps, as long as the lines tell enough.
    expect(languageOfTexts([...texts].reverse())).toBe(language);
  });

  test("is that of most of it, whatever a dish is called", () => {
    expect(languageOfTexts(["Pasta con pollo y arroz", ...GERMAN.slice(1)])).toBe("de-CH");
    expect(languageOfTexts(["Chili con carne", ...ENGLISH.slice(1)])).toBe("en");
    expect(languageOfTexts(["Fish and Chips with the best Sauce", ...GERMAN.slice(1)])).toBe("de-CH");
  });

  test.each([
    { texts: [] },
    { texts: ["Pizza"] },
    { texts: ["Tiramisu", "250 g Mascarpone", "4 dl Espresso"] },
    // French, which the app does not have.
    { texts: ["Gâteau aux carottes", "Battre les œufs avec le sucre.", "Ajouter les carottes et les amandes, verser dans le moule."] },
    // As much of one as of the other.
    { texts: ["Die Eier mit dem Zucker schaumig rühren und kühl stellen.", "Beat the eggs with the sugar until fluffy and chill."] },
  ])("is unknown if nobody could tell: $texts", ({ texts }) => {
    expect(languageOfTexts(texts)).toBeNull();
  });
});
