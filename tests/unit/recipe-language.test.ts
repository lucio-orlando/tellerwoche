import { describe, expect, test } from "vitest";
import { languageOfTexts } from "@/domain/recipe-language";

const GERMAN = ["Rüeblikuchen", "250 g Rüebli, fein gerieben", "5 Eier", "Die Eier mit dem Zucker schaumig rühren.", "Rüebli und Mandeln dazugeben, in die Form füllen und backen."];
const ENGLISH = ["Carrot cake", "250 g carrots, finely grated", "5 eggs", "Beat the eggs with the sugar until fluffy.", "Add the carrots and almonds, pour into the tin and bake."];
const SPANISH = ["Tarta de zanahoria", "250 g de zanahorias ralladas", "5 huevos", "Batir los huevos con el azúcar hasta que espumen.", "Añadir las zanahorias y las almendras, verter en el molde y hornear."];
const FRENCH = ["Gâteau aux carottes", "250 g de carottes finement râpées", "5 œufs", "Battre les œufs avec le sucre jusqu’à ce qu’ils moussent.", "Ajouter les carottes et les amandes, verser dans le moule et cuire."];
const ITALIAN = ["Torta di carote", "250 g di carote, grattugiate fini", "5 uova", "Sbattere le uova con lo zucchero fino a renderle spumose.", "Aggiungere le carote e le mandorle, versare nello stampo e cuocere."];

describe("the language of a recipe", () => {
  test.each([["de-CH", GERMAN], ["en", ENGLISH], ["es", SPANISH], ["fr", FRENCH], ["it", ITALIAN]] as const)("is %s by its small words", (language, texts) => {
    expect(languageOfTexts([...texts])).toBe(language);
    // Also without its steps, as long as the lines tell enough.
    expect(languageOfTexts([...texts].reverse())).toBe(language);
  });

  test.each([
    ["de-CH", ["Birchermüesli", "200 g Haferflocken", "3 dl Milch", "Alles mischen."]],
    ["de-CH", ["Rösti", "1 kg Kartoffeln", "2 EL Butter", "Kartoffeln raffeln und salzen.", "In der Butter goldbraun braten."]],
    ["en", ["Pancakes", "200 g flour", "2 eggs", "300 ml milk", "Fry in a hot pan."]],
    ["es", ["Tortilla", "4 huevos", "1 cebolla", "Sal"]],
    ["es", ["Garbanzos fritos", "1 cebolla", "Escurre bien los garbanzos.", "Pica la cebolla en trozos.", "Mezcla todo con el aceite."]],
    ["fr", ["Crêpes", "250 g de farine", "Mettre la farine dans une terrine.", "Mélanger avec le lait et laisser reposer la pâte.", "Que la poêle soit chaude."]],
    ["fr", ["Œufs au plat", "2 œufs", "Beurre", "Sel"]],
    ["it", ["Carbonara", "Cuocere la pasta al dente.", "Mescolare le uova con il pecorino e una presa di pepe.", "Aggiungere la pasta con la pancetta."]],
    ["it", ["Frittata", "4 uova", "1 cipolla", "Sale"]],
  ] as const)("is %s for a short one as well: %s", (language, texts) => {
    expect(languageOfTexts([...texts])).toBe(language);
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
    { texts: ["Porridge", "50 g oats", "Cook gently."] },
    // Languages that the app does not have, and that share many words with those it has.
    { texts: ["Arroz de legumes", "1 cebola", "Refogue a cebola com o alho no azeite por 5 minutos.", "Junte o arroz e a água para cozer."] },
    { texts: ["Pannenkoeken", "250 g bloem", "3 eieren", "Meng de bloem met de melk en de eieren.", "Bak de pannenkoeken in een hete pan."] },
    { texts: ["Uiensoep", "4 uien", "Snijd de uien in ringen en bak ze in de boter.", "Voeg de bouillon toe en laat 20 minuten koken."] },
    // As much of one as of the other.
    { texts: ["Die Eier mit dem Zucker schaumig rühren und kühl stellen.", "Beat the eggs with the sugar until fluffy and chill."] },
  ])("is unknown if nobody could tell: $texts", ({ texts }) => {
    expect(languageOfTexts(texts)).toBeNull();
  });
});
