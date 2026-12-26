import { describe, expect, test } from "vitest";
import { pieceNames, saysMore } from "@/domain/wording";

describe("whether a line says more than its amount and its food", () => {
  test.each([
    ["600 g Lauch", "Lauch"],
    ["800 g Kartoffeln", "Kartoffel"],
    ["2 Äpfel", "Apfel"],
    ["2 Eier", "Ei"],
    ["zwei Zwiebeln", "Zwiebel"],
    ["200 bis 300 g Lauch", "Lauch"],
    ["3 tbsp of Olivenöl", "Olivenöl"],
    ["180 g Rahm", "Rahm, Durchschnitt"],
    ["300 g rote Linsen", "Rote Linsen"],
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
