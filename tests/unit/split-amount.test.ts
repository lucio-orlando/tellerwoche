import { expect, test } from "vitest";
import { splitAmount } from "@/app/(app)/rezepte/split-amount";

test.each([
  ["300 g Magronen", "300 g", "Magronen"],
  ["500g Mehl", "500g", "Mehl"],
  ["2 Zwiebeln, in Ringen", "2", "Zwiebeln, in Ringen"],
  ["2 grosse Zwiebeln", "2", "grosse Zwiebeln"],
  ["1.5 dl Rahm", "1.5 dl", "Rahm"],
  ["1 1/2 TL Salz", "1 1/2 TL", "Salz"],
  ["½ Zitrone", "½", "Zitrone"],
  ["2-3 EL Olivenöl", "2-3 EL", "Olivenöl"],
  ["2 bis 3 Äpfel", "2 bis 3", "Äpfel"],
  ["1 Packung Petersilie", "1 Packung", "Petersilie"],
  ["200 gr. Mehl", "200 gr.", "Mehl"],
  ["1 gr. Zwiebel", "1", "gr. Zwiebel"],
  ["1 Pck. Vanillezucker", "1 Pck.", "Vanillezucker"],
  ["2 cucharadas de aceite", "2 cucharadas", "de aceite"],
  // The unit stays with its number, whatever comes after it.
  ["1 Dose (400 g) Pelati", "1 Dose", "(400 g) Pelati"],
  ["400 g (1 Dose) Pelati", "400 g", "(1 Dose) Pelati"],
  ["3 EL (45 ml) Öl", "3 EL", "(45 ml) Öl"],
  ["1 cup (240 ml) milk", "1 cup", "(240 ml) milk"],
  ["100 g 70%-Schokolade", "100 g", "70%-Schokolade"],
  ["2 Stück «Weggli»", "2 Stück", "«Weggli»"],
  ["1 EL. Öl", "1 EL.", "Öl"],
  ["2 Dosen à 400 g Pelati", "2 Dosen", "à 400 g Pelati"],
])("«%s» is %s of «%s»", (line, amount, food) => {
  expect(splitAmount(line)).toEqual({ amount, food });
});

test.each([
  "Salz", "Backpapier", "wenig Butter", "ca. 300 g Mehl", "500 g", "",
  // The number is a part of the food, or of something longer.
  "3-Minuten-Reis", "200-g-Packung Feta", "70 % Schokolade", "7up zum Ablöschen", "2 x 250 g Mozzarella", "1 (400 g) Dose", "1.000 g Mehl",
  // Without a space after the unit, there is no place to cut.
  "1 kg, geschält", "500 g/1 Packung Mehl", "1 Pfund-Brot", "2 EL.",
  // The amount goes on after the unit.
  "500 g / 1 Packung Mehl", "1 EL + 1 TL Öl", "100 g – 120 g Mehl", "2 Dosen x 400 g Pelati",
])("«%s» stays whole", (line) => {
  expect(splitAmount(line)).toEqual({ amount: null, food: line });
});

test("nothing of a line gets lost", () => {
  for (const line of ["300 g Magronen", "2  Zwiebeln", "1 EL  Öl", "2 l Bouillon", "3 g Safran", "400 g (1 Dose) Pelati"]) {
    const { amount, food } = splitAmount(line);
    expect([amount, food].filter((part) => part !== null).join(" ")).toBe(line);
  }
});
