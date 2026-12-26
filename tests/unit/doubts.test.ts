import { describe, expect, test } from "vitest";
import { cookedFormOf, type NamedFood } from "@/domain/cooked-food";
import { type DoubtedFood, doubtOf } from "@/domain/doubts";
import { readLine } from "@/domain/ingredient-line";

const values = { kcal: 0, protein: 0, carbs: 0 };
const fat = (grams: number): DoubtedFood => ({
  per100g: { ...values, fat: grams }, portions: [{ unit: "ml", grams: 0.9 }], section: "gewuerze_oel", cooked: null,
});
const OIL = fat(100);
const BUTTER = fat(82);
const food = (section: DoubtedFood["section"], cooked: DoubtedFood["cooked"]): DoubtedFood => ({ ...fat(1), section, cooked });
const RICE = food("vorrat", { boiledId: "cooked rice" });
const MILLET = food("vorrat", { boiledId: null });
const CHICKEN = food("fleisch_fisch", { boiledId: null });
const CARROT = food("gemuese_fruechte", { boiledId: null });
const MILK = food("milch_eier", null);

const doubt = (line: string, of: DoubtedFood) => {
  const read = readLine(line);
  return doubtOf(read, read, of);
};

describe("more fat than anybody eats", () => {
  test.each([
    "Öl zum Frittieren", "Öl fürs Frittieren", "Öl zum Fritieren", "Öl zum Ausbacken", "Öl zum Herausbacken", "Öl zum Rausbacken",
    "Öl zum schwimmend Backen", "Öl zum Schwimmendbacken", "Öl für die Fritteuse", "Öl (Friteuse)", "Öl zum Braten", "Öl z. Anbraten",
    "Öl f. d. Pfanne", "Öl in der Pfanne", "Öl für den Wok", "Öl für Fondue", "Frittieröl", "Bratfett", "Zum Braten: Öl",
    "oil for frying", "oil for deep-frying", "oil for deep fat frying", "oil to deep-fry", "oil for stir-frying", "oil for the fryer",
    "oil for the pan", "frying oil", "extra virgin olive oil for frying",
    "aceite para freír", "aceite para freir", "aceite para fre\u0069\u0301r", "aceite para la freidora", "aceite para fritura", "aceite de freír",
    "aceite para la sartén", "aceite para sofreír",
  ])("2 dl %s stay in the pan", (line) => expect(doubt(`2 dl ${line}`, OIL)).toBe("frying"));

  test.each([
    "Öl für irgendetwas", "Öl zum Backen", "Öl für die Marinade", "Öl für die Beilage", "Öl nach Bedarf", "Öl nach Wahl", "heisses Öl", "Öl in der Form", "Öl auf dem Blech", "Öl für den Teig und die Form",
    "Öl für den Teig (und zum Einfetten)", "Öl für den Boden der Form",
    "oil for whatever", "oil as needed", "oil to brown the meat", "oil in the tin",
    "aceite para otra cosa", "mantequilla para el pan", "butter for the cake tin", "butter for cake and frosting", "butter for the pie", "mantequilla en el molde", "aceite al gusto",
  ])("2 dl %s may be something else", (line) => expect(doubt(`2 dl ${line}`, OIL)).toBe("purpose"));

  test.each([
    "Butter", "Butter, weich", "kalte Butter, in Würfeln", "Butter für den Teig", "Butter, für die Füllung", "Für den Teig: Butter", "Butter für den Teig, kalt",
    "Butter für den Mürbeteig", "Butter für die Creme", "butter for the pie crust", "butter for the cake batter", "mantequilla para la masa quebrada",
    "butter for the dough", "butter, softened to room temperature", "extra virgin olive oil", "mantequilla para la masa", "Butter (z. B. Kochbutter)",
  ])("200 g %s are eaten", (line) => expect(doubt(`200 g ${line}`, BUTTER)).toBeNull());

  test.each([
    "Butter, plus etwas mehr für die Form", "Butter plus extra für irgendetwas", "Butter und noch etwas mehr zum Braten", "Butter & etwas mehr für die Form", "Butter (plus etwas mehr für die Form)",
    "Butter + etwas mehr für die Form", "Butter sowie Butter für die Form", "Butter für den Teig, sowie Butter für die Form", "Butter und etwas Butter für die Form",
    "butter, plus extra", "butter, plus extra for frying", "butter, plus more for the pan", "butter, and more for the pan", "butter, plus a little for the pan", "butter plus extra butter for the tin",
    "butter, plus extra for greasing, softened", "mantequilla, más un poco para engrasar", "mantequilla y un poco ma\u0301s para el molde", "mantequilla, más mantequilla para el molde",
  ])("200 g %s: only the addition is for something else", (line) => expect(doubt(`200 g ${line}`, BUTTER)).toBeNull());

  test.each([
    "Butter und für die Form", "Butter und Butter für die Form", "Butter für den Teig sowie für die Form", "Butter und etwas für die Form", "Butter, etwas für die Form",
    "Butter, mehr oder weniger für die Form", "Butter, extra für die Form", "Butter für die Form, plus etwas mehr", "Butter, plus etwas mehr, für die Form",
    "Butter, plus 20 g für die Form", "Butter, plus extra für die Form (20 g)", "butter and some for the tin", "butter, plus one spoon for the tin",
    "butter and extra virgin olive oil for the tin", "mantequilla y para el molde",
  ])("200 g %s: the amount can be for that", (line) => expect(doubt(`200 g ${line}`, BUTTER)).toBe("purpose"));

  test("an addition needs an amount that it is added to", () => {
    expect(doubt("Butter, plus etwas mehr für die Form: 200 g", BUTTER)).toBe("purpose");
    expect(doubt("200 ml Öl zum Braten, plus etwas mehr für die Form", OIL)).toBe("frying");
  });

  test("more than 500 g is too much for one line, whatever it is for", () => {
    const line = (amount: string) => [doubt(`${amount} Butter`, BUTTER), doubt(`${amount} Butter für den Teig`, BUTTER), doubt(`${amount} Butter zum Braten`, BUTTER)];
    expect(line("500 g")).toEqual([null, null, "frying"]);
    expect(line("501 g")).toEqual(["purpose", "purpose", "frying"]);
    expect(line("400-600 g")).toEqual(["purpose", "purpose", "frying"]);
    expect(doubt("1 Flasche Öl", OIL)).toBeNull();
    expect(doubt("1 kg Mayonnaise", fat(75.2))).toBeNull();
  });

  test("up to 50 g are eaten, whatever they are for", () => {
    expect([doubt("50 g Butter zum Braten", BUTTER), doubt("51 g Butter zum Braten", BUTTER)]).toEqual([null, "frying"]);
    expect([doubt("3 EL Öl zum Braten", OIL), doubt("4 EL Öl zum Braten", OIL)]).toEqual([null, "frying"]);
    expect(doubt("100 to 150 g butter", BUTTER)).toBeNull();
  });

  test("a weight that nobody knows can be more", () => {
    expect(doubt("1 Flasche Öl zum Braten", OIL)).toBe("frying");
  });

  test("only of what is hardly anything but fat", () => {
    expect(doubt("250 g Margarine zum Braten", fat(77))).toBe("frying");
    expect(doubt("250 g Mayonnaise für den Salat", fat(75.2))).toBeNull();
    expect(doubt("500 g Kartoffeln zum Frittieren", fat(0))).toBeNull();
  });
});

describe("food that is cooked already", () => {
  test.each([
    "Reis, kalt", "kalter Reis", "eiskalter Reis", "Reis, gekühlt", "Reis, abgekühlt", "warmer Reis", "Reis, heiss", "cold rice", "chilled rice", "hot rice",
    "arroz frío", "arroz frio", "arroz bien frío", "arroz tibio",
  ])("%s", (line) => {
    expect([doubt(`200 g ${line}`, RICE), doubt(`200 g ${line}`, MILLET), doubt(`200 g ${line}`, CARROT)]).toEqual(["cooked", "cooked", "cooked"]);
    expect(doubt(`200 g ${line}`, MILK)).toBeNull();
  });

  test.each(["Reis, zimmerwarm", "rice, at room temperature", "arroz a temperatura ambiente", "Reis, zerdrückt", "Reis, weich", "Reis, in Scheiben"])(
    "dry goods are never like %j", (line) => {
      expect([doubt(`200 g ${line}`, RICE), doubt(`200 g ${line}`, MILLET), doubt(`200 g ${line}`, CHICKEN)]).toEqual(["cooked", null, null]);
    },
  );

  test.each([
    "Reis, kalt abgespült", "Reis kalt gewaschen", "Reis, heiss abgespült", "Reis, kalt abgebraust", "Reis, kalt gespült", "Reis, kurz kalt abgespült", "kalt gewaschener Reis", "Reis, kalt gut abgespült",
    "Reis, unter kaltem Wasser abgespült", "Reis, unter fliessend kaltem Wasser abgespült", "Reis, in kaltem Wasser gewaschen", "Reis, gewaschen in kaltem Wasser", "Reis, kalt abspülen",
    "rice, cold rinsed", "rice, rinsed in cold water", "rice, rinsed well under cold running water", "rice, washed with warm water",
    "arroz lavado en frío", "arroz, enjuagado con agua fría", "arroz lavado con abundante agua fri\u0301a",
    "Spaghetti, in Stücke gebrochen", "spaghetti, broken into pieces", "espaguetis, partidos en trozos",
  ])("%j is dry: the water was cold, or it was broken", (line) => expect(doubt(`200 g ${line}`, RICE)).toBeNull());

  test.each([
    "kalter Reis, abgespült", "kalter gewaschener Reis", "gewaschener kalter Reis", "Reis, kalt abgespült, kalt", "Reis, abgespült, kalt", "Reis, kalt abgeschreckt", "Reis, gekocht und kalt abgespült",
    "rice, cooked, rinsed in cold water", "arroz cocido, lavado en frío",
    "cold rinsed rice", "cold rice, rinsed", "rice, rinsed until cold", "arroz frío lavado", "arroz frío, lavado", "arroz lavado, frío", "kalte Spaghetti, in Stücke gebrochen",
  ])("%j can be cooked in spite of that", (line) => expect(doubt(`200 g ${line}`, RICE)).toBe("cooked"));

  test("only meat is pulled when it is cooked", () => {
    expect([doubt("300 g shredded chicken", CHICKEN), doubt("300 g Poulet, zerzupft", CHICKEN)]).toEqual(["cooked", "cooked"]);
    expect(doubt("300 g shredded carrots", CARROT)).toBeNull();
  });

  test.each(["Reis", "Reis, gewaschen", "rice, rinsed", "feiner Reis", "arroz lavado", "Reis für die Füllung"])(
    "nothing is wrong with %j", (line) => expect(doubt(`200 g ${line}`, RICE)).toBeNull(),
  );
});

describe("which foods are eaten cooked", () => {
  const named = (sourceName: string | null, kcal: number, carbs = 0, section: NamedFood["section"] = "vorrat"): NamedFood =>
    ({ id: sourceName ?? "own", sourceName, section, per100g: { kcal, carbs } });
  const cooked = [
    named("Reis poliert, in Salzwasser (unjodiert) gekocht", 117), named("Linse, geschält, gekocht", 131),
    named("Linse, ganz, gekocht (ohne Zugabe von Fett und Salz)", 111), named("Hühnerei, ganz, festgekocht", 156),
    named("Lachs, Zucht, Filet, gedämpft", 200), named("Aprikose, gedünstet, abgetropft", 45),
  ];

  test.each<[string, NamedFood, string | null]>([
    ["rice", named("Reis poliert, trocken", 352, 78), "Reis poliert, in Salzwasser (unjodiert) gekocht"],
    ["whole lentils", named("Linse, ganz, getrocknet", 313, 39), "Linse, ganz, gekocht (ohne Zugabe von Fett und Salz)"],
    ["an egg, which stays as it is", named("Hühnerei, ganz, roh", 140, 0, "milch_eier"), null],
    ["dried apricots", named("Aprikose, getrocknet", 239, 50), null],
    ["millet, of which there is no cooked one", named("Hirse", 354, 69), null],
    ["rice of a household", named(null, 350, 78), null],
  ])("%s", (_name, dry, boiledId) => expect(cookedFormOf(dry, cooked)).toEqual({ boiledId }));

  test.each([
    named("Linse, ganz, gekocht (ohne Zugabe von Fett und Salz)", 111), named("Lachs, geräuchert", 173, 0, "fleisch_fisch"),
    named("Vorzugsbutter", 746, 0, "milch_eier"), named("Trinkwasser", 0, 0, "getraenke"), named(null, 60, 5, "milch_eier"),
    named("Kuchenteig, ungebacken", 400, 46, "brot"),
  ])("$sourceName is what it is", (one) => expect(cookedFormOf(one, cooked)).toBeNull());
});
