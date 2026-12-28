import { describe, expect, test } from "vitest";
import {
  candidatesOf, dishEndOf, mainWordsOf, plainWords, saysRaw, searchWordsOf, termOf, withoutUmlauts, wordingOf,
} from "@/domain/food-words";

const wholes = (name: string) => candidatesOf(name).filter(({ whole }) => whole).map(({ term }) => term);
const parts = (name: string) => candidatesOf(name).filter(({ whole }) => !whole).map(({ term }) => term);

describe("words", () => {
  test("lose capitals, punctuation, accents and invisible characters, but keep umlauts", () => {
    expect(plainWords("  Crème-fraîche, GRUYÈRE!  ")).toEqual(["creme", "fraiche", "gruyere"]);
    expect(plainWords("Rüebli Öl Süßkartoffel")).toEqual(["rüebli", "öl", "süsskartoffel"]);
    expect(plainWords("Ru\u0308ebli Voll\u00adrahm")).toEqual(["rüebli", "vollrahm"]);
  });

  test("are the same for whoever has no key for the French letters", () => {
    expect(plainWords("Œufs, bœuf")).toEqual(plainWords("Oeufs, boeuf"));
    expect(plainWords("huile d’olive")).toEqual(plainWords("huile d'olive"));
  });

  test("never hold anything that means something in a search pattern", () => {
    expect(plainWords("50%_'\\\"; drop")).toEqual(["50", "drop"]);
    expect(plainWords("…–%%% \u0000")).toEqual([]);
  });

  test("are limited in number and length, however long the text", () => {
    for (const text of ["a".repeat(1e6), "a ".repeat(1e6), "(".repeat(1e6), "ﷺ".repeat(1e5), "e\u0301".repeat(1e5)]) {
      const started = performance.now();
      const terms = candidatesOf(text).map(({ term }) => term);
      expect(performance.now() - started).toBeLessThan(200);
      expect(terms.length).toBeLessThan(1000);
      expect(Math.max(0, ...terms.map((term) => term.length))).toBeLessThan(400);
    }
  });
});

describe("terms", () => {
  test.each([
    ["Zwiebel, roh", "zwiebel"],
    ["Reis poliert, trocken", "reis poliert getrocknet"],
    ["trockene Tomaten", "tomaten getrocknet"],
    ["gruene Bohnen, geroestet", "bohnen geröstet grün"],
    ["Erbse, grün, roh", "erbse grün"],
    ["grüne Erbse", "erbse grün"],
    ["Tomate, getrocknet", "tomate getrocknet"],
    ["getrocknete Tomate", "tomate getrocknet"],
    ["Tomaten (Dose)", "tomaten konserve"],
    ["TK-Erbsen", "erbsen tiefgekühlt"],
  ])("%s is stored as %s", (name, term) => {
    expect(termOf(name)).toBe(term);
  });
});

describe("candidates", () => {
  test.each([
    ["Zwiebeln", "zwiebel"],
    ["Zwiebel(n)", "zwiebel"],
    ["Tomaten", "tomate"],
    ["Äpfel", "apfel"],
    ["Walnüsse", "walnuss"],
    ["Avocados", "avocado"],
    ["grosse, reife Bio-Tomaten", "tomate"],
    ["frische Zwiebeln", "zwiebel"],
  ])("%s is wholly %s", (name, term) => {
    expect(wholes(name)).toContain(term);
  });

  test("the longest singular comes first, so that cherries are not the schnapps", () => {
    const terms = wholes("Kirschen");
    expect(terms.indexOf("kirsche")).toBeLessThan(terms.indexOf("kirsch"));
  });

  test("short words are not cut down to others", () => {
    expect(wholes("Eis")).toEqual(["eis"]);
    expect(wholes("Reis")).toEqual(["reis"]);
  });

  test("words that change the food are only left out for a suggestion", () => {
    expect(wholes("geräucherter Lachs")).toContain("lachs geräuchert");
    expect(wholes("geräucherter Lachs")).not.toContain("lachs");
    expect(parts("geräucherter Lachs")).toContain("lachs");
    expect(wholes("gekochter Reis")).not.toContain("reis");
  });

  test("a compound is what it ends with, and never what it begins with", () => {
    expect(parts("Reisessig")).toContain("essig");
    expect(parts("Walnussöl")).toContain("öl");
    const all = ["Reisessig", "Kokosmilch", "Erdnussbutter", "Milchreis"].flatMap(candidatesOf).map(({ term }) => term);
    for (const beginning of ["kokos", "erdnuss"]) expect(all).not.toContain(beginning);
    expect(candidatesOf("Reisessig").map(({ term }) => term)).not.toContain("reis");
    expect(wholes("Kokosmilch")).not.toContain("milch");
    expect(wholes("Erdnussbutter")).not.toContain("butter");
  });

  test("what is fresh is looked up as such first, as some foods are only known dried or in oil", () => {
    const terms = wholes("grosse frische Datteln");
    expect(terms).toEqual(expect.arrayContaining(["dattel frisch", "dattel"]));
    expect(terms.indexOf("dattel frisch")).toBeLessThan(terms.indexOf("dattel"));
  });

  test("dry is not left out, as a dried food is another one", () => {
    expect(wholes("trockene Tomaten")).toContain("tomate getrocknet");
    expect(wholes("trockene Tomaten")).not.toContain("tomate");
    expect(parts("trockene Tomaten")).toContain("tomate");
  });

  test.each([
    ["Rueebli", "Rüebli"], ["Ruebli", "Rübli"], ["Kaese", "Käse"], ["Kase", "Käse"], ["Oel", "Öl"],
    ["Nuesslisalat", "Nüsslisalat"], ["Nusslisalat", "Nüsslisalat"], ["Sossen-Pulver", "Sossen-Pulver"],
  ])("%s and %s meet in the spelling without umlauts", (typed, stored) => {
    expect(wholes(typed)).toContain(withoutUmlauts(termOf(stored)));
  });

  test.each([
    ["yaourt avec miel", "yaourt"], ["yaourt sans sucre", "yaourt"], ["yogurt senza zucchero", "yogurt"],
  ])("%s is above all %s, whatever is added or missing", (name, main) => {
    expect(parts(name)).toContain(main);
    expect(parts(name)).not.toContain(name.split(" ").at(-1));
  });

  test.each(["riz non cuit", "pâtes non cuites", "riso non cotto", "lenticchie non cotte", "fagioli non cotti"])("%s is raw", (name) => {
    expect(saysRaw(name)).toBe(true);
  });

  test("nothing comes from nothing", () => {
    for (const name of ["", " ", "!?", "roh", "frisch"]) expect(candidatesOf(name)).toEqual([]);
  });
});

describe("a wording to remember", () => {
  test("keeps every word, so that two long ones stay different", () => {
    expect(wordingOf(" Rote  ZWIEBELN, fein gehackt ")).toBe("rote zwiebeln fein gehackt");
    const nine = "eins zwei drei vier fünf sechs sieben acht neun";
    expect(wordingOf(nine)).toBe(nine);
    expect(wordingOf("a".repeat(1e6))).toHaveLength(200);
  });
});

test("other spellings are compared by the main words only", () => {
  expect(mainWordsOf("fein gehackte Zuchetti")).toBe("zuchetti");
  for (const name of ["", "!?", "roh"]) expect(mainWordsOf(name)).toBe("");
});

describe("words being typed", () => {
  test("may lose their endings and umlauts, and what goes without saying", () => {
    expect(searchWordsOf("grüne Erb")).toEqual([["grün", "grüne", "grune"], ["erb"]]);
    expect(searchWordsOf("rohe Zwie")).toEqual([["zwie"]]);
    expect(searchWordsOf("oel")).toEqual([["oel", "ol"]]);
  });

  test("keep the last word, which may go on", () => {
    expect(searchWordsOf("roh")).toEqual([["roh"]]);
    expect(searchWordsOf("trocken")).toEqual([["getrocknet", "trocken"]]);
  });
});

test("a sauce is only another spelling of a sauce, and a curry of nothing", () => {
  expect(dishEndOf("Tomatten-Sauce, gekocht")).toBe("sauce");
  for (const name of ["Dill", "Saucenpulver", ""]) expect(dishEndOf(name), name).toBeUndefined();
  for (const name of ["Pouletcurry", "Thai-Curry", "Linsen-Chili", "Gemspfeffer"]) expect(mainWordsOf(name), name).toBe("");
  for (const name of ["Curry", "Chilis", "Zitronenpfeffer", "Salz und Curry"]) expect(mainWordsOf(name), name).not.toBe("");
});

test("a name says that the food is raw, whichever way it does", () => {
  for (const name of ["Spätzli, roh", "rohe Spätzli", "Spätzli (ungekocht)", "Spätzli, noch nicht gekocht", "uncooked spätzli", "spätzli sin cocer"]) {
    expect(saysRaw(name), name).toBe(true);
  }
  for (const name of ["Spätzli", "Spätzli, gekocht", "Rohschinken", "Rohrzucker", "", "!?"]) expect(saysRaw(name), name).toBe(false);
});
