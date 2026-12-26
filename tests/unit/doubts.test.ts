import { describe, expect, test } from "vitest";
import { type DoubtedFood, doubtOf } from "@/domain/doubts";
import { readLine } from "@/domain/ingredient-line";

const values = { kcal: 0, protein: 0, carbs: 0 };
const fat = (grams: number): DoubtedFood => ({
  per100g: { ...values, fat: grams }, portions: [{ unit: "ml", grams: 0.9 }],
});
const OIL = fat(100);
const BUTTER = fat(82);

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
