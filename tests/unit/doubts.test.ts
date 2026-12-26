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
    "Öl für den Teig (und zum Einfetten)", "Öl für den Boden der Form", "Öl und etwas mehr zum Braten",
    "oil, plus extra for the pan", "oil for whatever", "oil as needed", "oil to brown the meat", "oil in the tin",
    "aceite para otra cosa", "mantequilla para el pan", "mantequilla en el molde", "aceite al gusto",
  ])("2 dl %s may be something else", (line) => expect(doubt(`2 dl ${line}`, OIL)).toBe("purpose"));

  test.each([
    "Butter", "Butter, weich", "kalte Butter, in Würfeln", "Butter für den Teig", "Butter, für die Füllung", "Für den Teig: Butter", "Butter für den Teig, kalt",
    "butter for the dough", "butter, softened to room temperature", "extra virgin olive oil", "mantequilla para la masa", "Butter (z. B. Kochbutter)",
  ])("200 g %s are eaten", (line) => expect(doubt(`200 g ${line}`, BUTTER)).toBeNull());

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
