import { describe, expect, test } from "vitest";
import { isFaithful } from "@/domain/faithful";
import { mentionsAmounts } from "@/domain/step-amounts";
import { linesOfSteps } from "@/domain/step-lines";

// What the app reads in a step, where two languages use the same word or say it in another way.

describe("a step names an amount", () => {
  test.each([
    // What is in the spoon, and not what it is done with.
    "Stir in a tablespoon of butter.", "Mix in a tablespoon of flour and cook.", "Dissolve the cornflour in a tablespoon of water.", "Stir in a tbsp of oil.",
    "In einem Esslöffel Wasser auflösen.", "Rühre in einem EL Wasser an.",
    "Disolver la maicena en una cucharada de agua.", "Mezclar con una cucharada de aceite.",
    "Arroser avec une cuillère à soupe d’huile.", "Condire con un cucchiaio d’olio.", "Sciogliere il lievito in un cucchiaio di latte.",
    "Ajouter un verre de vin.", "Aggiungere un bicchiere di vino.",
    "Sbattere sei uova.", "Aggiungere sei cucchiai di zucchero.", "Couper deux oignons.",
  ])("%j", (step) => expect(mentionsAmounts(step)).toBe(true));
});

describe("a step names no amount", () => {
  test.each([
    // A sauce, and a verb in German and Italian.
    "Add the demi-glace and simmer.", "Demi-glace zugeben und köcheln.",
    "Der Teig sei weich, heisst es.", "Dabei sei Vorsicht geboten.", "Wichtig sei, dass der Teig kalt ist.", "Es sei eine gute Idee.", "Se sei di fretta, usa il forno.",
    // Parts and sides
    "Fill the tin half-way.", "Turn the bread half-way through.",
    "Couper les tomates en deux.", "Faire dorer des deux côtés.", "Mélanger les deux préparations.", "Tagliare in quattro.", "Rosolare sui due lati.", "Mescolare i due composti.",
    // Times
    "Cuire 20 mn.", "Cuire pendant 1 h 15.", "Cuire 1 heure 30.", "Cuire trois quarts d’heure.", "Cuocere tre quarti d’ora.", "Cuocere per 1 ora e 30.",
    // The oven
    "Préchauffer le four (th. 6-7).", "Préchauffer le four (th 7).", "Cuire à four moyen.", "Cuire à four doux.",
    // Tools and places
    "À l’aide d’une cuillère, mélanger.", "Con l’aiuto di un cucchiaio, mescolare.", "Mélanger avec une cuillère en bois.", "Mescolare con un cucchiaio di legno.",
    "Stir with a wooden spoon.", "Versare nel mezzo della fontana.", "Montare a velocità media con le fruste.",
  ])("%j", (step) => expect(mentionsAmounts(step)).toBe(false));
});

describe("a translation", () => {
  test.each([
    ["5 cc de vainilla", "5 ml Vanille"], ["250 c.c. de leche", "250 ml Milch"], ["2 cc de sel", "2 TL Salz"],
    ["1200 g Mehl", "1 200 g de farine"], ["1500 ml Wasser", "1 500 ml d’eau"], ["1’200 g Mehl", "1\u00a0200 g de farine"],
    ["Zwei Eier beigeben", "Ajouter deux œufs"], ["In zwei Hälften schneiden", "Cut in half"], ["Auf beiden Seiten anbraten", "Faire dorer des deux côtés"],
    ["Rinse the rice once.", "Den Reis einmal waschen."], ["Mehl sieben", "Tamiser la farine"], ["Einen EL Öl erhitzen", "Chauffer une cuillère à soupe d’huile"],
    ["2 Min. backen", "Cuire 2 mn"], ["1 pointe de couteau de sel", "1 Messerspitze Salz"], ["El pan", "Das Brot"],
  ])("%j → %j is faithful", (original, translated) => expect(isFaithful(original, translated)).toBe(true));

  test.each([
    ["250 c.c. de leche", "250 TL Milch"], ["1 200-g-Packung Tofu", "1200 g de tofu"], ["1200 g Mehl", "200 g de farine"],
    ["Zwei Eier beigeben", "Ajouter trois œufs"], ["Drei Eier verquirlen", "Sbattere due uova"], ["Zwei Esslöffel Öl", "Trois cuillères à soupe d’huile"],
    ["Zwei Eier beigeben", "Ajouter 3 œufs"], ["Einen EL Öl erhitzen", "Chauffer une cuillère à café d’huile"], ["2 Std. backen", "Cuire 2 mn"], ["1 pointe de couteau de sel", "1 Tasse Salz"],
  ])("%j → %j is not", (original, translated) => expect(isFaithful(original, translated)).toBe(false));
});

test("fish is no peach, though both end in one letter", () => {
  const lines = [["pesca", "1 pesca"], ["pesce", "300 g di pesce"], ["latte", "1 latta di latte"], ["zucche", "2 zucche"]].map(([id, text]) => ({ id: id!, text: text!, food: null }));
  const named = linesOfSteps(["Pulire il pesce e cuocerlo.", "Tagliare la zucca."], lines);
  expect(named.map((ids) => [...ids])).toEqual([["pesce"], ["zucche"]]);
});

test("a hostile recipe does not hold up the app", () => {
  const lines = Array.from({ length: 200 }, (_, i) => ({ id: `${i}`, text: `200 g beurre ${"e ".repeat(240)}`.trim(), food: null }));
  const start = performance.now();
  linesOfSteps(Array.from({ length: 100 }, (_, i) => `Ajouter le beurre ${i}.`), lines);
  isFaithful("½".repeat(2000), "½".repeat(2000));
  // Reading all lines again for every step took minutes.
  expect(performance.now() - start).toBeLessThan(2000);
});
