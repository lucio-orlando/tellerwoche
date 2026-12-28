import { describe, expect, test } from "vitest";
import { fullNameOf, isSameWord, pieceNames, saysMore } from "@/domain/wording";

describe("one and several in Italian", () => {
  test.each([
    ["pesca", "pesche"], ["pesce", "pesci"], ["arancia", "arance"], ["ciliegia", "ciliegie"], ["uovo", "uova"], ["pane", "pani"], ["noce", "noci"], ["asparago", "asparagi"],
  ])("%s and %s are the same", (one, many) => expect([isSameWord(one, many), isSameWord(many, one)]).toEqual([true, true]));
  test.each([["pesca", "pesce"], ["sala", "sale"], ["latta", "latte"], ["panna", "panne"], ["pasta", "paste"]])("%s and %s are not", (one, other) => {
    expect([isSameWord(one, other), isSameWord(other, one)]).toEqual([false, false]);
  });
});

describe("whether a line says more than its amount and its food", () => {
  test.each([
    ["600 g Lauch", "Lauch"],
    ["800 g Kartoffeln", "Kartoffel"],
    ["2 Äpfel", "Apfel"],
    ["2 Eier", "Ei"],
    ["zwei Zwiebeln", "Zwiebel"],
    ["200 bis 300 g Lauch", "Lauch"],
    ["3 tbsp of Olivenöl", "Olivenöl"],
    ["180 g Rahm", "Rahm (Durchschnitt)"],
    ["300 g rote Linsen", "Rote Linsen"],
    ["200g Mehl", "Mehl"],
    ["½ TL Salz", "Salz"],
    ["Prise Salz", "Salz"],
    ["zwei EL Olivenöl", "Olivenöl"],
    ["fünf Eier", "Ei"],
    ["2 Esslöffel Olivenöl", "Olivenöl"],
    ["1 Teelöffel Salz", "Salz"],
    ["3 Stück Zitronen", "Zitrone"],
    ["1 Päckchen Backpulver", "Backpulver"],
    ["1 Büchse Pelati", "Pelati"],
  ])("%s does not", (line, food) => {
    expect(saysMore(line, food)).toBe(false);
  });

  test.each([
    ["500 g Lauch, in Ringen", "Lauch"],
    ["ca. 200 g Mehl", "Mehl"],
    ["2 grosse Zwiebeln", "Zwiebel"],
    ["1 grosse Dose Pelati", "Pelati"],
    ["1 Dose Pelati (400 g)", "Pelati"],
    ["250 g Mehl Typ 550", "Mehl"],
    ["2 dl Rahm 35%", "Rahm"],
    ["2 dl Rahm", "Vollrahm"],
    ["2 Eis", "Ei"],
    ["300 g Spinat oder Mangold", "Spinat"],
    ["2 onions", "Zwiebel"],
    // How the food is cut, not how much of it there is.
    ["200 g Schinken, Tranchen", "Schinken"],
    ["200 g Speck, Scheiben", "Speck"],
    ["200 g Brot (Scheiben)", "Brot"],
    ["250 g Mozzarella Kugeln", "Mozzarella"],
    ["2 Rüebli, Scheiben", "Rüebli"],
    ["200 g Pouletbrust am Stück", "Pouletbrust"],
    ["200g Dose Thon", "Thon"],
    // The app has no unit for these, so only the wording names them.
    ["1 Würfel Hefe", "Hefe"],
    ["2 Stangen Lauch", "Lauch"],
    ["8 Blatt Gelatine", "Gelatine"],
  ])("%s does, or could", (line, food) => {
    expect(saysMore(line, food)).toBe(true);
  });
});

describe("what pieces of a food are called", () => {
  test.each([
    ["2 Zwiebeln, fein gehackt", "Zwiebel", { one: "Zwiebel", many: "Zwiebeln" }],
    ["2 Eier", "Ei", { one: "Ei", many: "Eier" }],
    ["2 rote Peperoni", "Peperoni, rot", { one: "Peperoni, rot", many: "rote Peperoni" }],
    // Nobody knows the plural here.
    ["1 Zwiebel", "Zwiebel", { one: "Zwiebel", many: null }],
    ["2 onions", "Zwiebel", { one: "Zwiebel", many: null }],
    ["2 Zwiebeln", "Schalotte", { one: "Schalotte", many: null }],
    // Not confirmed, so there is only the wording.
    ["2 Eier von Nachbars Hühnern", null, { one: null, many: "Eier von Nachbars Hühnern" }],
    ["1 Riesenrübe", null, { one: "Riesenrübe", many: null }],
  ])("%s as %s", (line, food, expected) => {
    expect(pieceNames(line, food)).toEqual(expected);
  });
});

describe("what the source says about a food beyond its short name", () => {
  test.each([
    ["Kuchenteig", "Kuchenteig (mit pflanzlichem Fett), ungebacken"],
    ["Lachs", "Lachs, Zucht, roh"],
    ["Pelati", "Tomate, geschält (Konserve)"],
  ])("%s is explained", (name, source) => expect(fullNameOf(name, source)).toBe(source));

  test.each([
    ["Lauch", "Lauch, roh"], ["Rahm (Durchschnitt)", "Rahm (Durchschnitt)"], ["Spätzli gebraten", "Spätzli gebraten (ohne Zugabe von Fett und Salz)"],
    ["Bifidus-Joghurt, nature", "Joghurt Bifidus, nature"], ["Omas Granola", null],
  ])("%s says everything", (name, source) => expect(fullNameOf(name, source)).toBeNull());
});
