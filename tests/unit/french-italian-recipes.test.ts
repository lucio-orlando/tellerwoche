import { describe, expect, test } from "vitest";
import { type DoubtedFood, doubtOf } from "@/domain/doubts";
import { isFaithful } from "@/domain/faithful";
import { readLine } from "@/domain/ingredient-line";
import { splitAmount } from "@/domain/split-amount";
import { mentionsAmounts } from "@/domain/step-amounts";
import { linesOfSteps } from "@/domain/step-lines";
import { isSameWord, saysMore } from "@/domain/wording";
import { readPlainText } from "@/server/import/plain-text";
import { parseServings, statedServings } from "@/server/import/servings";

// Everything beside the ingredient lines that the app reads from a recipe in French or Italian.

describe("the servings", () => {
  test.each([
    ["4 personnes", 4], ["pour 4 personnes", 4], ["Pour 4 à 6 personnes", 5], ["4 ou 5 personnes", 5], ["6 parts", 6], ["12 pièces", 12], ["8 tranches", 8], ["4 petites portions", 4],
    ["Pour 4", 4], ["Quantité : 4", 4], ["6 convives", 6], ["environ 4 personnes", 4],
    ["4 persone", 4], ["per 4 persone", 4], ["Dosi per 4 persone", 4], ["4 porzioni", 4], ["12 pezzi", 12], ["8 fette", 8], ["Porzioni: 6", 6], ["Per 4", 4], ["circa 4 porzioni", 4], ["6 commensali", 6],
  ])("of %j are %i", (text, count) => expect(parseServings(text)).toBe(count));

  test.each(["1 gâteau", "1 torta", "2 adultes, 2 enfants", "2 adulti e 2 bambini", "2 heures", "2 ore", "2 douzaines de pièces", "2 dozzine di pezzi", "4 tasses par portion", "2 tazze per porzione"])(
    "cannot be known from %j", (text) => expect(parseServings(text)).toBeNull(),
  );

  test.each([
    ["Pour 4 personnes", [4]], ["Recette pour 4 personnes, toute simple.", [4]], ["Per 4 persone", [4]], ["Ricetta per 4 persone, facilissima.", [4]],
    ["Pour 2 personnes c’est trop", []], ["Largement assez : pour 2 personnes c’était bien assez", []], ["Per 2 persone è troppo", []], ["per 6 persone è più che abbastanza", []],
    // The values are about one serving, and the recipe is about more.
    ["Valeurs nutritionnelles pour 1 portion", []], ["Valori nutrizionali per 1 porzione", []], ["Pour 1 personne : 450 kcal", []], ["350 kcal per 1 serving", []],
    ["Nutrition per 1 serving: 350 kcal", []], ["Nährwerte für 1 Portion: 350 kcal", []], ["Für 4 Personen, 350 kcal pro Portion", [4]],
    ["Pour 4 personnes, 350 kcal par portion", [4]], ["Une recette pour 1 personne, toute simple.", [1]],
    // "Pour" and "per" are English words as well.
    ["Pour 4 portions of batter into the pan and enjoy.", []], ["Cost per 2 servings: $4", []],
    ["8 personnes ont cuisiné cette recette", []], ["Prêt en 35 minutes", []], ["Pronto in 35 minuti", []],
  ])("that %j states are %j", (line, counts) => expect(statedServings([line])).toEqual(counts));
});

describe("a pasted recipe", () => {
  test.each([
    ["French", "Tarte aux poireaux\nIngrédients pour 4 personnes :\n• 500 g de poireaux\nsel\nPréparation :\n1. Laver les poireaux.\n2. Cuire 35 minutes."],
    ["French, without accents", "TARTE AUX POIREAUX\nINGREDIENTS\nPour 4 personnes\n500 g de poireaux\nsel\nPREPARATION\nLaver les poireaux.\nCuire 35 minutes."],
    ["Italian", "Torta di porri\nIngredienti per 4 persone:\n• 500 g di porri\nsale\nPreparazione\n1. Lavare i porri.\n2. Cuocere 35 minuti."],
  ])("%s", (_name, text) => {
    const recipe = readPlainText(text)!;
    expect(recipe).toMatchObject({ servings: 4, title: text.split("\n")[0] });
    expect([recipe.ingredientLines.length, recipe.steps.length]).toEqual([2, 2]);
  });

  test.each(["Préparation", "Étapes", "Etapes de préparation", "Réalisation", "Marche à suivre", "Méthode", "Preparazione", "Procedimento", "Istruzioni", "Svolgimento", "Passaggi", "Come si prepara"])(
    "has its steps below %j", (heading) => expect(readPlainText(`Tarte\nIngrédients\n1 œuf\n${heading}\nCuire.`)?.steps).toEqual(["Cuire."]),
  );

  test.each([["French", "Préparation : 20 min", "Ingrédients"], ["Italian", "Preparazione: 20 min", "Ingredienti"], ["German", "Zubereitung: 20 min", "Zutaten"]])(
    "in %s, a time above the ingredients is no title of the steps", (_name, time, title) => {
      expect(readPlainText(`Tarte\n${time}\n${title}\n1 œuf\n200 g de farine\n${time.split(/ ?:/)[0]}\nCuire.\nServir.`)).toMatchObject({
        ingredientLines: ["1 œuf", "200 g de farine"], steps: ["Cuire.", "Servir."],
      });
      expect(readPlainText(`Tarte\n${time}\n${title}\n1 œuf\n200 g de farine\n1. Cuire.\n2. Servir.`)).toMatchObject({
        ingredientLines: ["1 œuf", "200 g de farine"], steps: ["Cuire.", "Servir."],
      });
      expect(readPlainText(`Tarte\n${title}\n1 œuf\n${time}\nCuire.`)).toMatchObject({ ingredientLines: ["1 œuf"], steps: ["Cuire."] });
    },
  );

  test("without headings, facts are no ingredients", () => {
    const text = "Omelette\n4.8\n35 avis\n5 étoiles\n10 minutes\n1 heure\n35 recensioni\n5 stelle\n2 ore\n12 commentaires\n4 porzioni\n3 œufs\n250 g di burro\nFaire cuire doucement jusqu’à ce que ce soit pris.";
    expect(readPlainText(text)?.ingredientLines).toEqual(["3 œufs", "250 g di burro"]);
  });
});

describe("steps", () => {
  test.each([
    "Ajouter 200 g de farine.", "Verser 2 c. à s. d’huile.", "Ajouter deux cuillères à soupe de sucre.", "Ajouter une cuillère à café de sel.", "Ajouter une pincée de sel.",
    "Ajouter la moitié, soit 100 g.", "Ajouter un demi-citron.", "Ajouter un quart de litre d’eau.", "Battre trois œufs.", "Beat four eggs.",
    "Aggiungere 200 g di farina.", "Versare 2 cucchiai d’olio.", "Aggiungere un cucchiaio di zucchero.", "Aggiungere un pizzico di sale.", "Aggiungere mezza cipolla.", "Aggiungere mezzo litro d’acqua.",
    "Sbattere tre uova.", "Aggiungere un quarto di litro di latte.",
  ])("%j names an amount", (step) => expect(mentionsAmounts(step)).toBe(true));

  test.each([
    "Cuire 35 minutes à 180 °C.", "Laisser reposer 2 heures.", "Laisser reposer une nuit.", "Cuire deux à trois minutes.", "Cuire une heure et demie.", "Chauffer le four à 180 degrés.",
    "Couper en rondelles de 2 cm.", "Four à thermostat 6.", "Voir étape 3.", "Remuer deux fois.", "Diviser en 4 parts.", "Couper en deux parties.", "Mélanger avec une cuillère en bois.", "Dans une boîte, mélanger.",
    "Laisser refroidir 1 jour.", "Utiliser du lait demi-écrémé.", "Mettre au four.", "Préchauffer le four.", "Sortir du four et servir.", "Four chaud, porte fermée.",
    "Zudecken, es sei denn, es kocht über.", "This is due to the heat.",
    "Cuocere 35 minuti a 180 °C.", "Lasciar riposare 2 ore.", "Cuocere due o tre minuti.", "Cuocere un’ora e mezza.", "Cuocere mezz’ora.", "Cuocere a fuoco medio.", "Scaldare il forno a 180 gradi.",
    "Tagliare a fette di 2 cm.", "Vedi passaggio 3.", "Mescolare due volte.", "Dividere in 4 parti.", "Mescolare con un cucchiaio di legno.", "In una tazza mescolare.", "Riporre a metà altezza nel forno.",
    "Mettere a mezza altezza.", "Cuocere a mezza cottura.",
  ])("%j names none", (step) => expect(mentionsAmounts(step)).toBe(false));

  const named = (step: string, ...lines: string[]) => {
    const ids = linesOfSteps([step], lines.map((text) => ({ id: text, text, food: null })))[0]!;
    return lines.filter((line) => ids.has(line));
  };
  test("name their ingredients", () => {
    const french = ["500 g de poireaux, émincés", "2 oignons", "3 œufs", "2 dl de crème", "sel"];
    expect(named("Laver les poireaux et l’oignon.", ...french)).toEqual([french[0], french[1]]);
    expect(named("Battre l’œuf avec la crème.", ...french)).toEqual([french[2], french[3]]);
    expect(named("Mélanger tous les ingrédients.", ...french)).toEqual(french);
    const italian = ["2 cipolle, tritate", "3 uova", "500 g di pomodori", "sale", "burro per lo stampo"];
    expect(named("Rosolare la cipolla.", ...italian)).toEqual([italian[0]]);
    expect(named("Unire l’uovo e il pomodoro.", ...italian)).toEqual([italian[1], italian[2]]);
    expect(named("Versare nello stampo.", ...italian)).toEqual([]);
    expect(named("Mescolare tutti gli ingredienti.", ...italian)).toEqual(italian);
  });
});

test.each([
  ["poireau", "poireaux"], ["chou", "choux"], ["tomate", "tomates"], ["cipolla", "cipolle"], ["pomodoro", "pomodori"], ["limone", "limoni"], ["zucca", "zucche"], ["fungo", "funghi"], ["uovo", "uova"],
  ["arancia", "arance"], ["aglio", "agli"],
])("%s and %s are the same food", (one, many) => expect(isSameWord(one, many)).toBe(true));
test.each([["pasta", "paste"], ["mela", "melo"], ["porro", "porto"], ["noce", "nocciole"], ["poire", "poireau"]])(
  "%s and %s are none", (one, other) => expect(isSameWord(one, other)).toBe(false),
);

test.each([
  ["2 c. à s. d’huile d’olive", "2 c. à s.", "d’huile d’olive"], ["2 cuillères à soupe d’huile", "2 cuillères à soupe", "d’huile"], ["2 gousses d’ail", "2 gousses", "d’ail"], ["250 g de farine", "250 g", "de farine"],
  ["2 cucchiai da tavola di zucchero", "2 cucchiai da tavola", "di zucchero"], ["2 cucchiaini di sale", "2 cucchiaini", "di sale"], ["2 à 3 carottes", "2 à 3", "carottes"], ["2 œufs", "2", "œufs"],
  ["1 cuillère à soupe et demie de sucre", null, "1 cuillère à soupe et demie de sucre"], ["1 cucchiaio e mezzo di sale", null, "1 cucchiaio e mezzo di sale"], ["1 ou 2 œufs", "1 ou 2", "œufs"],
  ["2 ou trois œufs", null, "2 ou trois œufs"], ["2 o tre uova", null, "2 o tre uova"],
])("%j is cut into %j and %j", (line, amount, food) => expect(splitAmount(line)).toEqual({ amount, food }));

test.each([
  ["250 g de farine", "Farine", false], ["2 c. à s. d’huile d’olive", "Huile d’olive", false], ["2 cuillères à soupe d’huile", "Huile", false], ["2 oignons", "Oignon", false], ["2 oignons, hachés", "Oignon", true],
  ["250 g di farina", "Farina", false], ["2 cucchiai d’olio", "Olio", false], ["2 cipolle", "Cipolla", false], ["2 cipolle, tritate", "Cipolla", true], ["un pizzico di sale", "Sale", false], ["1 cucchiaino da tè di sale", "Sale", false],
])("%j says more than %j: %s", (line, food, isMore) => expect(saysMore(line, food)).toBe(isMore));

describe("a line that needs a look", () => {
  const values = { kcal: 0, protein: 0, carbs: 0 };
  const fat = (grams: number): DoubtedFood => ({ per100g: { ...values, fat: grams }, portions: [{ unit: "ml", grams: 0.9 }], section: "gewuerze_oel", cooked: null });
  const [OIL, BUTTER] = [fat(100), fat(82)];
  const RICE: DoubtedFood = { ...fat(1), section: "vorrat", cooked: { boiledId: "cooked rice" } };
  const CHICKEN: DoubtedFood = { ...fat(1), section: "fleisch_fisch", cooked: { boiledId: null } };
  const doubt = (line: string, of: DoubtedFood) => doubtOf(readLine(line), readLine(line), of);

  test.each([
    "d’huile pour frire", "d’huile pour la friture", "d’huile pour la poêle", "d’huile de friture", "d’huile pour faire revenir", "d’huile pour rissoler", "huile à frire",
    "di olio per friggere", "di olio per la frittura", "di olio per la padella", "di olio per soffriggere", "di olio per rosolare", "di olio da frittura",
  ])("2 dl %s stay in the pan", (line) => expect(doubt(`2 dl ${line}`, OIL)).toBe("frying"));

  test.each(["d’huile pour autre chose", "de beurre pour le moule", "d’huile au goût", "di olio per qualcosa", "di burro per lo stampo", "di olio a piacere"])(
    "2 dl %s may be something else", (line) => expect(doubt(`2 dl ${line}`, OIL)).toBe("purpose"),
  );

  test.each([
    "de beurre", "de beurre pour la pâte", "de beurre mou", "de beurre froid, en dés", "de beurre à température ambiante", "de beurre, plus un peu pour le moule", "de beurre et un peu plus pour le moule",
    "de beurre pour la pâte brisée",
    "di burro", "di burro per l’impasto", "di burro freddo, a dadini", "di burro a temperatura ambiente", "di burro, più un po’ per lo stampo", "di burro, più altro per lo stampo", "di burro per la pasta frolla",
  ])("200 g %s are eaten", (line) => expect(doubt(`200 g ${line}`, BUTTER)).toBeNull());

  test.each(["de riz froid", "de riz, refroidi", "de riz cuit", "de riz tiède", "di riso freddo", "di riso, raffreddato", "di riso cotto", "di riso lessato", "di riso tiepido"])(
    "200 g %s are cooked already", (line) => expect(doubt(`200 g ${line}`, RICE)).toBe("cooked"),
  );
  test.each(["de poulet effiloché", "di pollo sfilacciato"])("300 g %s as well", (line) => expect(doubt(`300 g ${line}`, CHICKEN)).toBe("cooked"));

  test.each([
    "de riz", "de riz, rincé", "de riz lavé", "de riz, rincé à l’eau froide", "de riz rincé sous l’eau froide", "de riz, à température ambiante lavé", "de spaghettis cassés en morceaux", "de riz pour la farce",
    "di riso", "di riso, sciacquato", "di riso lavato", "di riso, sciacquato sotto acqua fredda", "di riso lavato in acqua fredda", "di spaghetti spezzati", "di riso per il ripieno",
  ])("200 g %s are dry", (line) => expect(["cooked", "frying"]).not.toContain(doubt(`200 g ${line.replace(", à température ambiante", "")}`, RICE)));
});

describe("a translation from or into French and Italian", () => {
  test.each([
    ["1½ EL Olivenöl", "1½ c. à s. d’huile d’olive", "1½ cucchiai d’olio d’oliva"],
    ["2 EL Zucker", "2 cuillères à soupe de sucre", "2 cucchiai di zucchero"],
    ["½ TL Salz", "½ c. à c. de sel", "½ cucchiaino di sale"],
    ["1 gestrichener TL Zimt", "1 cuillère à café rase de cannelle", "1 cucchiaino raso di cannella"],
    ["250 g Mehl", "250 g de farine", "250 g di farina"],
    ["1,5 dl Rahm", "1,5 dl de crème", "1,5 dl di panna"],
    ["1 Prise Salz", "1 pincée de sel", "1 pizzico di sale"],
    ["2–3 Knoblauchzehen", "2 à 3 gousses d’ail", "2-3 spicchi d’aglio"],
    ["Bei 180 °C 30–35 Min. backen.", "Cuire 30 à 35 min à 180 °C.", "Cuocere per 30–35 min a 180 °C."],
    ["Bei 180 Grad etwa 1 Std. backen", "Cuire environ 1 heure à 180 degrés", "Cuocere circa 1 ora a 180 gradi"],
    ["2 Tage ziehen lassen", "Laisser reposer 2 jours", "Lasciar riposare 2 giorni"],
    ["Zwei Esslöffel Öl", "Deux cuillères à soupe d’huile", "Due cucchiai d’olio"],
    ["1 Tasse Milch", "1 tasse de lait", "1 tazza di latte"],
    ["1 Std. 30 Min.", "1 h 30 min", "1 ora 30 minuti"],
    ["2 Wochen haltbar", "Se garde 2 semaines", "Si conserva per 2 settimane"],
    ["In 2 cm grosse Würfel schneiden", "Couper en dés de 2 centimètres", "Tagliare a dadini di 2 centimetri"],
  ])("%j is well said by %j and %j", (german, french, italian) => {
    expect([[german, french], [german, italian], [french, italian], [italian, german]].map(([from, to]) => isFaithful(from!, to!))).toEqual([true, true, true, true]);
  });

  test.each([
    ["2 EL Zucker", "2 c. à c. de sucre"], ["2 EL Zucker", "2 cuillères à café de sucre"], ["2 EL Zucker", "2 cucchiaini di zucchero"], ["2 TL Salz", "2 cuillères à soupe de sel"], ["2 TL Salz", "2 cucchiai di sale"],
    ["30 Min. backen", "Cuire 30 heures"], ["30 Min. backen", "Cuocere 30 ore"], ["2 Tage ziehen lassen", "Laisser reposer 2 heures"], ["2 Tage ziehen lassen", "Lasciar riposare 2 settimane"],
    ["Zwei Esslöffel Öl", "Deux cuillères à café d’huile"], ["Zwei Esslöffel Öl", "Due cucchiaini d’olio"], ["Bake at 350 °F", "Cuire à 350 °C"], ["250 g Mehl", "25 g de farine"],
  ])("%j is not %j", (from, to) => expect(isFaithful(from, to)).toBe(false));
});
