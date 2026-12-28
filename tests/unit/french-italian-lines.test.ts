import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readLine } from "@/domain/ingredient-line";
import { kindsOf } from "@/domain/line-words";
import type { Unit } from "@/domain/units";

// Ingredient lines as large recipe sites in France, Italy and Switzerland write them.

const one = (amount: number) => ({ min: amount, max: amount });
type Expected = [amount: number | [number, number] | null, unit: Unit | null, plainName: string];
const toParts = ([amount, unit, plainName]: Expected) => {
  const [min, max = min] = [amount].flat();
  return { quantity: min == null ? null : { min, max: max! }, unit, plainName };
};

describe("a line that can only mean one amount", () => {
  test.each<[string, ...Expected]>([
    // French
    ["250 g de farine", 250, "g", "farine"],
    ["250 grammes de farine tamisée", 250, "g", "farine"],
    ["200 g de farine T55", 200, "g", "farine"],
    ["1 kg de pommes de terre, épluchées et coupées en dés", 1, "kg", "pommes de terre"],
    ["2 dl de crème entière", 2, "dl", "crème entière"],
    ["1 litre de lait", 1, "l", "lait"],
    ["20 cl de vin blanc", 200, "ml", "vin blanc"],
    ["1 livre de tomates", 500, "g", "tomates"],
    ["2 oignons finement hachés", 2, null, "oignons"],
    ["2 gros oignons, émincés", 2, null, "oignons"],
    ["1 petite carotte en rondelles", 1, null, "carotte"],
    ["2 ou 3 carottes", [2, 3], null, "carottes"],
    ["2 à 3 carottes moyennes", [2, 3], null, "carottes"],
    ["environ 300 g de courgettes", 300, "g", "courgettes"],
    ["3 œufs", 3, null, "œufs"],
    ["1 œuf battu", 1, null, "œuf"],
    ["une pincée de sel", 1, "prise", "sel"],
    ["Pincée de sel", 1, "prise", "sel"],
    ["1 pointe de couteau de cannelle", 1, "prise", "cannelle"],
    ["deux gousses d’ail pressées", 2, "zehe", "ail"],
    ["2 gousses d'ail", 2, "zehe", "ail"],
    ["1 bouquet de persil plat", 1, "bund", "persil plat"],
    ["1 botte de radis", 1, "bund", "radis"],
    ["1 sachet de levure chimique", 1, "packung", "levure chimique"],
    ["un demi-citron", 0.5, null, "citron"],
    ["½ citron", 0.5, null, "citron"],
    ["250 g de petits pois", 250, "g", "petits pois"],
    ["4 dl de lait demi-écrémé", 4, "dl", "lait demi-écrémé"],
    ["50 g de beurre demi-sel, fondu", 50, "g", "beurre demi-sel"],
    ["50 g de beurre à température ambiante", 50, "g", "beurre"],
    ["100 g de parmesan râpé", 100, "g", "parmesan"],
    ["200 g de farine pour la pâte", 200, "g", "farine"],
    ["sel selon le goût", null, null, "sel"],
    // Italian
    ["250 g di farina", 250, "g", "farina"],
    ["250 grammi di farina 00", 250, "g", "farina"],
    ["250 g di farina di tipo 00 setacciata", 250, "g", "farina"],
    ["1 chilo di patate, sbucciate e tagliate a cubetti", 1, "kg", "patate"],
    ["2 dl di panna intera", 2, "dl", "panna intera"],
    ["1 litro di latte", 1, "l", "latte"],
    ["un etto di prosciutto crudo", 100, "g", "prosciutto crudo"],
    ["2 etti di parmigiano grattugiato", 200, "g", "parmigiano"],
    ["mezzo chilo di pomodori", 0.5, "kg", "pomodori"],
    ["mezza cipolla tritata", 0.5, null, "cipolla"],
    ["2 cipolle grandi, tritate finemente", 2, null, "cipolle"],
    ["1 cipolla media", 1, null, "cipolla"],
    ["2 uova medie", 2, null, "uova"],
    ["due uova", 2, null, "uova"],
    ["una presa di sale", 1, "prise", "sale"],
    ["1 pizzico di sale", 1, "prise", "sale"],
    ["2 spicchi d’aglio schiacciati", 2, "zehe", "aglio"],
    ["1 mazzetto di prezzemolo", 1, "bund", "prezzemolo"],
    ["1 bustina di lievito per dolci", 1, "packung", "lievito per dolci"],
    ["sale q.b.", null, null, "sale"],
    ["sale quanto basta", null, null, "sale"],
    ["un po’ di sale", null, null, "sale"],
    ["un peu de sel", null, null, "sel"],
    ["50 g di burro a temperatura ambiente", 50, "g", "burro"],
    ["2 pere mature", 2, null, "pere mature"],
    ["200 g di more", 200, "g", "more"],
    ["olio per friggere", null, null, "olio"],
    // A written weight beats the unit.
    ["1 boîte (400 g) de tomates pelées", 400, "g", "tomates"],
    ["2 boîtes de 400 g de tomates pelées", 800, "g", "tomates"],
    ["2 sachets de 150 g chacun de feta", 300, "g", "feta"],
    ["2 boîtes de tomates pelées, au total 800 g", 800, "g", "tomates"],
    ["1 scatola di pelati da 400 g", 400, "g", "pelati"],
    ["2 scatole da 400 g di pelati", 800, "g", "pelati"],
    ["2 confezioni di feta da 150 g ciascuna", 300, "g", "feta"],
    ["2 lattine di pelati, in totale 800 g", 800, "g", "pelati"],
    ["2 c. à s. (30 ml) d’huile", 30, "ml", "huile"],
  ])("%j", (line, ...expected) => {
    const { quantity, unit, plainName, isClear } = readLine(line);
    expect({ quantity, unit, plainName, isClear }).toEqual({ ...toParts(expected), isClear: true });
  });
});

describe("spoons", () => {
  test.each([
    "2 cuillères à soupe", "2 cuillère à soupe", "2 cuillerées à soupe", "2 cuill. à soupe", "2 cuil. à soupe", "2 cuill à soupe", "2 c. à soupe", "2 c à soupe",
    "2 c. à s.", "2 c.à.s.", "2 c à s", "2 càs", "2 CàS", "2 cs", "2 c.s.", "2 cas", "2 cuilleres a soupe", "2 grandes cuillères à soupe", "2 cuillères à soupe bombées",
    "2 cucchiai", "2 cucchiai da tavola", "2 cucchiai da minestra", "2 cucchiai colmi", "2 cucchiai rasi",
  ])("%s are tablespoons", (measure) => {
    expect(readLine(`${measure} de sucre`)).toMatchObject({ quantity: one(2), unit: "el", plainName: "sucre", isClear: true });
  });

  test.each([
    "1 cuillère à café", "1 cuillère à thé", "1 cuill. à café", "1 c. à café", "1 c. à thé", "1 c. à c.", "1 c.à.c.", "1 càc", "1 cac", "1 cuillère à café rase",
    "1 cucchiaino", "1 cucchiaino da caffè", "1 cucchiaino da tè", "1 cucchiaio da tè", "1 cucchiaino raso",
  ])("%s is a teaspoon", (measure) => {
    expect(readLine(`${measure} de sucre`)).toMatchObject({ quantity: one(1), unit: "tl", plainName: "sucre", isClear: true });
  });

  test("are not clear if they can mean something else", () => {
    // A spoon of any size.
    expect(readLine("2 cuillères de sucre")).toMatchObject({ unit: "el", isClear: false });
    // Coffee spoons in Italian and French, and millilitres everywhere else.
    expect(readLine("2 cc de sel")).toMatchObject({ unit: "tl", isClear: false });
    expect(readLine("100 cc de lait")).toMatchObject({ quantity: one(100), unit: "ml", isClear: true });
    expect(readLine("1 cuillère à dessert de sucre")).toMatchObject({ isClear: false });
  });
});

describe("a line that a person has to understand", () => {
  test.each([
    "100 g de beurre et 200 g de sucre", "1 œuf, 200 g de farine", "2 boîtes de tomates (400 g)", "1 grosse boîte de tomates", "1 petite boîte de maïs", "1 boîte de maïs (grande)",
    "1 verre de lait", "2 tasses de farine", "3 branches de thym", "1 tête d’ail", "1 cuillère à soupe et demie de sucre",
    "100 g di burro e 200 g di zucchero", "2 scatole di pelati (400 g)", "1 scatola grande di pelati", "1 barattolo piccolo di mais", "1 bicchiere di latte", "2 tazze di farina",
    "1 douzaine d’œufs", "une demi-douzaine d’œufs", "una dozzina di uova", "1 rametto di timo", "1 cucchiaio e mezzo di zucchero", "un paio di carote", "4 petti di pollo (600 g)", "4 blancs de poulet (600 g)",
  ])("%j", (line) => expect(readLine(line)).toMatchObject({ isClear: false, hasAmount: true }));
});

describe("the name holds every word that matters", () => {
  test.each([
    ["3 c. à s. d’huile d’olive", "huile d’olive"],
    ["3 c. à s. d'huile d'olive vierge extra", "huile d'olive vierge extra"],
    ["le jus d’un citron", "jus d’un citron"],
    ["olio extravergine d’oliva q.b.", "olio extravergine d’oliva"],
    ["200 g dell’impasto", "impasto"],
    ["riso ai funghi", "riso ai funghi"],
    ["yaourt sans sucre", "yaourt sans sucre"],
    ["lentilles cuites", "lentilles cuites"],
    ["lenticchie già cotte", "lenticchie già cotte"],
    ["200 g de thon à l’huile", "thon à l’huile"],
    ["500 g de viande hachée", "viande hachée"],
    ["fromage de chèvre", "fromage de chèvre"],
    ["poivre du moulin", "poivre"],
    ["100 g de noix concassées", "noix concassées"],
    ["riz non cuit", "riz non cuit"],
  ])("%j is %j", (line, name) => expect(readLine(line).name).toBe(name));

  test("and no small word hides a food in any language", () => {
    const names = JSON.parse(readFileSync("data/food-names.json", "utf8")) as Record<"source" | "en" | "es" | "fr" | "it", string>[];
    const isHidden = (name: string) => !kindsOf(name.split(/[ ’]/)).includes("telling") && readLine(`100 g de ${name}`).name !== name;
    const silent = names.flatMap(({ fr, it, en, es }) => [fr, it, en, es]).filter(isHidden);
    expect(silent).toEqual([]);
  });

  test.each([
    ["les mûres", "mûres"], ["le pere", "pere"], ["petits pois", "petits pois"], ["la crème", "crème"], ["le more", "more"], ["pelati", "pelati"], ["i ceci", "ceci"],
  ])("%s keeps %s", (line, name) => expect(readLine(line).plainName).toBe(name));
});

describe("cans and jars", () => {
  test.each<[string, name: string, count: number, each: number]>([
    ["1 boîte de lentilles (400 g)", "lentilles", 1, 400],
    ["2 boîtes de 400 g de lentilles, égouttées", "lentilles", 2, 400],
    ["1 bocal de lentilles (400 g)", "lentilles", 1, 400],
    ["2 scatole di lenticchie da 400 g", "lenticchie", 2, 400],
    ["1 lattina di lenticchie (400 g), sgocciolate", "lenticchie", 1, 400],
    ["1 barattolo di ceci (400 g)", "ceci", 1, 400],
  ])("%j is %s, %i with %i g each", (line, name, count, each) => {
    const { can, isCanned, isClear, ...found } = readLine(line);
    expect({ can, isCanned, isClear, name: found.name }).toEqual({
      can: { count: one(count), each: { quantity: one(each), unit: "g" }, isSmall: false, isDrained: false }, isCanned: true, isClear: true, name,
    });
  });

  test.each(["1 petite boîte de lentilles (220 g)", "1 scatola piccola di lenticchie (220 g)", "1 scatoletta di tonno (80 g)"])(
    "%j is small", (line) => expect(readLine(line).can).toMatchObject({ isSmall: true }),
  );

  test.each([
    "1 boîte de lentilles (400 g, poids égoutté 240 g)", "1 boîte de lentilles (poids net égoutté 240 g)", "1 boîte de lentilles (400 g, 240 g égouttées)",
    "1 scatola di lenticchie (400 g, peso sgocciolato 240 g)", "1 scatola di lenticchie (peso netto sgocciolato: 240 g)", "1 scatola di ceci (400 g, 240 g sgocciolati)",
  ])("%j says what is left without the liquid", (line) => {
    expect(readLine(line).can).toEqual({ count: one(1), each: { quantity: one(240), unit: "g" }, isSmall: false, isDrained: true });
  });

  test.each([
    ["250 g de lentilles en boîte", "lentilles"], ["250 g de lentilles en conserve", "lentilles"], ["250 g de lentilles (bocal), égouttées", "lentilles"],
    ["250 g di lenticchie in scatola", "lenticchie"], ["250 g di ceci in barattolo", "ceci"], ["250 g di ceci (lattina)", "ceci"],
  ])("without the word for the can, %j is %s", (line, name) => expect(readLine(line)).toMatchObject({ name, isCanned: true }));

  test("the tin for baking is none", () => {
    expect(readLine("Beurre pour le moule").isCanned).toBe(false);
    expect(readLine("Burro per lo stampo").isCanned).toBe(false);
  });
});

test.each<[string, boolean]>([
  ["Papier cuisson", true], ["1 feuille de papier sulfurisé", true], ["film alimentaire", true], ["Pour la sauce", true], ["Pour l’appareil :", true], ["Garniture :", true],
  ["carta da forno", true], ["pellicola trasparente", true], ["Per l’impasto", true], ["Per la salsa:", true], ["Ripieno:", true],
  ["Farine :", false], ["Burro:", false], ["Pour le moule du beurre", false], ["garniture", false], ["un peu", false], ["4 brochettes", false],
])("%j needs no food: %s", (line, isNoFood) => expect(readLine(line).isNoFood).toBe(isNoFood));

test("long lines are quick", () => {
  for (const text of ["c. à ", "d’", "cuill. ", "un peu ", "1 c. à s. et ", "in "]) {
    const started = performance.now();
    readLine(text.repeat(20_000));
    expect(performance.now() - started, text).toBeLessThan(200);
  }
});
