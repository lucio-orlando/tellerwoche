import { describe, expect, test } from "vitest";
import { readLine } from "@/domain/ingredient-line";
import { isNoFood } from "@/domain/line-words";
import type { Unit } from "@/domain/units";

// A word of one language often looks like another one elsewhere. If the app mixes them up, a food loses its name and
// becomes another one, or an amount changes, and nobody is asked.

describe("the name of a food keeps what looks like a small word or a remark", () => {
  test.each([
    // Broth in Spanish, "hot" in Italian.
    ["1 l de caldo de pollo", "caldo de pollo"],
    ["500 ml de caldo de verduras", "caldo de verduras"],
    ["750 ml caldo de pescado", "caldo de pescado"],
    ["1 l de caldo vegetal", "caldo vegetal"],
    ["200 ml de caldo", "caldo"],
    ["2 dl di latte caldo", "latte"],
    ["2 dl di latte, caldo", "latte"],
    // Monkfish in Spanish, "grated" in French.
    ["600 g de lomos de rape", "lomos de rape"],
    ["1 cola de rape", "cola de rape"],
    ["400 g de rape limpio", "rape limpio"],
    ["100 g de gruyère râpé", "gruyère"],
    ["100 g de parmesan, râpé finement", "parmesan"],
    // Blackberries in Italian.
    ["Lamponi e more 200 g", "Lamponi e more"],
    ["200 g di lamponi e more", "lamponi e more"],
    ["200 g di more e lamponi", "more e lamponi"],
    ["200 g di more fresche", "more fresche"],
    ["confettura di more 200 g", "confettura di more"],
    // Tea in French.
    ["2 sachets de thé vert", "thé vert"],
    ["200 ml de thé noir", "thé noir"],
    // Swiss half-white flour and bread, "until" in German.
    ["500 g Farine bise", "Farine bise"],
    ["500 g de farine d’épeautre bise", "farine d’épeautre bise"],
    ["200 g de pain bis", "pain bis"],
    // Cheeses, liqueurs, lentils and biscuits.
    ["1 Vacherin Mont d’Or", "Vacherin Mont d’Or"],
    ["1 Tête de Moine", "Tête de Moine"],
    ["2 EL Grand Marnier", "Grand Marnier"],
    ["200 g chana dal", "chana dal"],
    ["Dal nach Gefühl", "Dal nach Gefühl"],
    ["Dal de lentejas rojas con espinacas", "Dal de lentejas rojas con espinacas"],
    ["100 g de petits beurres", "petits beurres"],
    ["200 g de petits fruits", "petits fruits"],
    ["200 g di piccoli frutti", "piccoli frutti"],
    ["800 g Fondue Käse", "Fondue Käse"],
    ["1 bouquet garni", "bouquet garni"],
    // Meat and cheese that are something else by what was done to them.
    ["400 g de steak haché", "steak haché"],
    ["200 g de fromage fondu", "fromage fondu"],
    ["300 g di formaggio fuso", "formaggio fuso"],
    ["Émincé de porc 400 g", "Émincé de porc"],
    ["400 g d’émincé de bœuf", "émincé de bœuf"],
    ["8 fusi di pollo", "fusi di pollo"],
    ["200 g di affettati misti", "affettati misti"],
    ["200 g di formaggio a pasta molle", "formaggio a pasta molle"],
    ["2 oignons, émincés très finement", "oignons"],
    ["2 zucchine affettate", "zucchine"],
    ["200 g Käse für Pasta", "Käse für Pasta"],
    // The apostrophe of a plural is none that joins two words.
    ["100 g confectioners' sugar", "confectioners' sugar"],
    ["200 g farmers’ cheese", "farmers’ cheese"],
    ["2 cuillères à soupe d’huile d’olive", "huile d’olive"],
  ])("%j is called %j", (line, name) => expect(readLine(line).plainName).toBe(name));

  test.each(["1 l de caldo de pollo", "750 ml caldo de pescado", "1 l de caldo vegetal", "200 ml de caldo", "600 g de lomos de rape", "400 g de rape limpio"])(
    "%j says nothing about its state or its purpose", (line) => expect(readLine(line)).toMatchObject({ state: null, purpose: null }),
  );
  test.each(["2 dl di latte caldo", "2 dl di latte, caldo"])("%j is hot", (line) => expect(readLine(line).state).toBe("served"));
});

const one = (amount: number) => ({ min: amount, max: amount });

describe("an amount is only clear if it can mean nothing else", () => {
  test.each<[string, number, Unit | null]>([
    ["250 c.c. de leche", 250, "ml"],
    ["100 c.c. de aceite", 100, "ml"],
    ["1 vaso (200 c.c.) de agua", 200, "ml"],
    ["1 presa di sale", 1, "prise"],
    ["1 presa de pollo", 1, null],
    ["Presa ibérica 400 g", 400, "g"],
    ["1 cebolla media", 1, null],
    ["Farina 0,5 kg", 0.5, "kg"],
    ["Farina 0.5 kg", 0.5, "kg"],
    ['500 g di farina "00"', 500, "g"],
    ["mezz’etto di prosciutto", 50, "g"],
    ["mezz'etto di burro", 50, "g"],
    ["1 demi-citron", 0.5, null],
    ["1 demi-litre de lait", 0.5, "l"],
    ["3/4 de litre de lait", 0.75, "l"],
    ["1/4 di litro di latte", 0.25, "l"],
    ["3/4 de cuillère à café de sel", 0.75, "tl"],
    ["3 bonnes cuillères à soupe de sucre", 3, "el"],
    ["1 cuillérée à soupe de sucre", 1, "el"],
    ["1 cuillière à soupe de sucre", 1, "el"],
    ["2 c. s. de sucre", 2, "el"],
    ["1 c. c. de sel", 1, "tl"],
    ["1 c-à-s d’huile", 1, "el"],
    ["2 cuillères à cafés d’huile", 2, "tl"],
    ["2 cucch. di zucchero", 2, "el"],
  ])("%j is %s %s", (line, amount, unit) => {
    const { quantity, unit: read, isClear } = readLine(line);
    expect({ quantity, unit: read }).toEqual({ quantity: one(amount), unit });
    // "c. c." is a spoon for coffee in Switzerland, and a millilitre elsewhere.
    expect(isClear).toBe(!/^\d c\. ?c/.test(line));
  });

  test.each([
    // The half stands behind the food or the unit.
    "Azúcar, 1 cucharada y media", "Agua, 1 litro y medio", "Patatas 1 kilo y medio", "Harina 2 cucharadas y media", "1 limón y medio", "Limones: 1 y medio",
    // Four or five tomatoes, and not 0.8 of one.
    "4/5 pomodori", "6/8 tomates", "2/3 zucchine",
    "2 c.c de sel", "2 cc de sel",
  ])("%j has to be asked", (line) => expect(readLine(line)).toMatchObject({ isClear: false, hasAmount: true }));

  test.each(["une vingtaine de tomates cerises", "una ventina di pomodorini", "1 costa di sedano", "1 tazzina di caffè"])(
    "%j is no single piece", (line) => expect(readLine(line).isClear && readLine(line).quantity?.max === 1).toBe(false),
  );

  test.each<[string, Unit[]]>([
    ["10 bouquets de brocoli", ["bund"]], ["2 spicchi di mela", ["zehe"]], ["2 gousses de vanille fendues", ["zehe"]], ["1 dose de safran", ["dose"]],
  ])("%j is not counted in %j", (line, units) => {
    expect(units).not.toContain(readLine(line).unit);
    expect(readLine(line).isCanned).toBe(false);
  });
});

describe("melted butter", () => {
  test.each(["100 g de beurre fondu", "60 g de beurre, fondu"])("in %j is no fat for a bath in the pan", (line) => {
    expect(readLine(line).purpose).toBeNull();
  });
  test.each(["1 l huile pour fondue", "1 l Öl für Fondue", "1 l huile pour la fondue"])("the oil in %j is", (line) => expect(readLine(line).purpose).toBe("frying"));
});

test.each([
  "essuie-tout", "cure-dents", "Papier absorbant", "carta assorbente", "Film étirable", "pellicola per alimenti", "spago da cucina", "Pour la pâte brisée :", "Per la pasta frolla:",
])("%j is no food", (line) => expect(isNoFood(line)).toBe(true));
test.each(["200 g de pâte brisée", "Pasta frolla", "per 2 uova"])("%j can be food", (line) => expect(isNoFood(line)).toBe(false));
