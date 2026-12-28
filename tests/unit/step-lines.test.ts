import { describe, expect, it } from "vitest";
import { linesOfSteps } from "@/domain/step-lines";

/** The lines of a recipe that a step names, as they are given. A food after "=" is the one that the household has confirmed. */
function named(step: string, ...lines: string[]): string[] {
  const all = lines.map((line) => {
    const [text, food = null] = line.split(" = ");
    return { id: line, text: text!, food };
  });
  const ids = linesOfSteps([step], all)[0]!;
  return lines.filter((line) => ids.has(line));
}

describe("linesOfSteps", () => {
  it("finds a food in the singular and the plural, and whatever is said about it", () => {
    const lines = ["320 g rote Linsen, gut gespült = Rote Linsen", "2 Zwiebeln, fein gehackt = Zwiebel", "3 Äpfel = Apfel"];
    expect(named("Die Linsen beigeben.", ...lines)).toEqual([lines[0]]);
    expect(named("Eine Zwiebel zur Seite legen.", ...lines)).toEqual([lines[1]]);
    expect(named("Den Apfel und die Zwiebeln braten.", ...lines)).toEqual([lines[1], lines[2]]);
  });

  it("finds a food by the end of its name, as steps are often short", () => {
    expect(named("Das Öl erhitzen.", "3 EL Rapsöl", "Salz")).toEqual(["3 EL Rapsöl"]);
    expect(named("Das Fleisch anbraten.", "500 g Rindfleisch", "1 Zwiebel")).toEqual(["500 g Rindfleisch"]);
  });

  it("finds a food by the beginning of what is made of it", () => {
    expect(named("Mit Zitronensaft abschmecken.", "1 Zitrone", "Salz")).toEqual(["1 Zitrone"]);
    expect(named("Die Knoblauchzehen pressen.", "2 Zehen Knoblauch")).toEqual(["2 Zehen Knoblauch"]);
    expect(named("Eigelb und Zucker schlagen.", "3 Eier", "80 g Zucker")).toEqual(["3 Eier", "80 g Zucker"]);
  });

  it("prefers the food with this very name", () => {
    const lines = ["2 dl Milch", "4 dl Kokosmilch", "200 g Reis", "1 EL Reisessig"];
    expect(named("Die Milch wärmen.", ...lines)).toEqual(["2 dl Milch"]);
    expect(named("Die Kokosmilch dazugiessen.", ...lines)).toEqual(["4 dl Kokosmilch"]);
    expect(named("Mit Reisessig beträufeln.", ...lines)).toEqual(["1 EL Reisessig"]);
  });

  it("does not take a quality or a purpose for the food", () => {
    expect(named("Die roten Linsen waschen.", "1 rote Peperoni", "200 g rote Linsen")).toEqual(["200 g rote Linsen"]);
    expect(named("In einer Pfanne braten.", "Butter für die Pfanne")).toEqual([]);
    expect(named("Alles in Ringe schneiden.", "1 Lauch, in Ringen")).toEqual([]);
  });

  it("does not take what is done for a food", () => {
    expect(named("Kurz braten.", "1 kg Rindsbraten")).toEqual([]);
    expect(named("Kurz braten.", "1 kg Braten")).toEqual([]);
    expect(named("Den Braten salzen.", "1 kg Braten")).toEqual(["1 kg Braten"]);
    expect(named("Kurz mitrösten, bis es duftet.", "2 TL Garam Masala")).toEqual([]);
  });

  it("does not take the shape that something is cut into for a food", () => {
    const lines = ["400 g Pouletstreifen", "1 Bouillonwürfel", "4 Brotscheiben", "50 g Schokoladestücke", "2 Rüebli"];
    expect(named("Die Rüebli in Streifen schneiden.", ...lines)).toEqual(["2 Rüebli"]);
    expect(named("Die Rüebli in 1 cm grosse Würfel schneiden.", ...lines)).toEqual(["2 Rüebli"]);
    expect(named("Rüebli in feine Scheiben oder Stücke schneiden.", ...lines)).toEqual(["2 Rüebli"]);
    // With an article, it is about what is there already.
    expect(named("Die Streifen anbraten.", ...lines)).toEqual(["400 g Pouletstreifen"]);
    expect(named("Den Bouillonwürfel auflösen.", ...lines)).toEqual(["1 Bouillonwürfel"]);
  });

  it("does not take the sauce that is being made for one from a bottle", () => {
    expect(named("Die Sauce über die Nudeln giessen.", "2 EL Sojasauce", "250 g Nudeln")).toEqual(["250 g Nudeln"]);
    expect(named("Mit Sojasauce würzen.", "2 EL Sojasauce")).toEqual(["2 EL Sojasauce"]);
    // What is bought as a dough is called so in every step.
    expect(named("Den Teig auswallen.", "1 Kuchenteig")).toEqual(["1 Kuchenteig"]);
  });

  it("knows that salting takes salt", () => {
    expect(named("Salzen, pfeffern und servieren.", "Salz", "Pfeffer aus der Mühle", "1 Zwiebel")).toEqual(["Salz", "Pfeffer aus der Mühle"]);
  });

  it("finds each of several foods in a line", () => {
    expect(named("Den Mangold unterheben.", "300 g Spinat oder Mangold")).toEqual(["300 g Spinat oder Mangold"]);
    expect(named("Mit Pfeffer würzen.", "Salz und Pfeffer")).toEqual(["Salz und Pfeffer"]);
  });

  it("takes all of them where the step says so, but not for the rest", () => {
    const lines = ["200 g Mehl", "1 Ei", "Backpapier"];
    expect(named("Alle Zutaten mischen.", ...lines)).toEqual(["200 g Mehl", "1 Ei"]);
    expect(named("Mix all the ingredients.", ...lines)).toEqual(["200 g Mehl", "1 Ei"]);
    expect(named("Mezclar todos los ingredientes.", ...lines)).toEqual(["200 g Mehl", "1 Ei"]);
    expect(named("Alle restlichen Zutaten mischen.", ...lines)).toEqual([]);
  });

  it("works in English and Spanish, also with a food in German", () => {
    expect(named("Fry the onions in the oil.", "2 onions = Zwiebel", "1 tbsp oil")).toEqual(["2 onions = Zwiebel", "1 tbsp oil"]);
    expect(named("Añadir la cebolla.", "2 cebollas", "1 tomate")).toEqual(["2 cebollas"]);
  });

  it("reads long steps to their end, and is quick with odd ones", () => {
    expect(named(`${"Rühren und warten. ".repeat(60)}Den Spinat unterheben.`, "300 g Spinat")).toEqual(["300 g Spinat"]);
    const start = performance.now();
    named("a-".repeat(5_000), ...Array.from({ length: 100 }, (_, i) => `${i} g ${"ab".repeat(40)}`));
    expect(performance.now() - start).toBeLessThan(500);
  });
});
