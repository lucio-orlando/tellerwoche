import { expect, test } from "vitest";
import { parseServings } from "@/server/import/servings";

test.each([
  ["4 Personen", 4],
  ["4–6 Personen", 5],
  ["4 - 6", 5],
  ["4 bis 5 Personen", 5],
  ["2 to 4 servings", 3],
  ["4 o 6 raciones", 5],
  [["4", "4 Portionen"], 4],
  [["1", "1 Kuchen", "12 Stück"], 12],
  [4, 4],
  ["4", 4],
  ["4.0", 4],
  ["2,5 Portionen", 3],
  ["Für 4 Personen", 4],
  ["Serves 6", 6],
  ["ca. 20 Stück à 30 g", 20],
  ["1 Kuchen (12 Stücke)", 12],
  ["Springform von 26 cm, 8 Personen", 8],
  ["500 g Teig für 2 Personen", 2],
  ["Für&nbsp;4&nbsp;Personen", 4],
  [{ "@type": "QuantitativeValue", value: 4, unitText: "Portionen" }, 4],
  ["4\u20106 Personen", 5],
  ["4\u20116 Personen", 5],
  ["4/6 personas", 5],
  ["4 à 6 personnes", 5],
  ["Portionen: 4", 4],
  ["Personen: 4-6", 5],
  ["26er Springform, 8 Stück", 8],
  [{ minValue: 4, maxValue: 6 }, 5],
])("%j means %i", (value, servings) => expect(parseServings(value)).toBe(servings));

test.each([
  "0",
  "",
  "ein Blech",
  "Blech 30 x 40 cm",
  "Springform 26 cm",
  "1 kg",
  "750 ml",
  "0.4",
  "26er Springform",
  "1 Springform (26 cm Durchmesser)",
  "Springform 26",
  "1 Kuchen",
  "1 Stück",
  "12 Muffins",
  ["1", "1 Blech"],
  "1'000 g",
  "1’000 Portionen",
  "1 000 g",
  "1 1/2 Liter",
  "1½ Liter",
  "2 ½ Portionen",
  "1/2 Portion",
  "6-4 Personen",
  "4-6-8 Personen",
  "3 x 4 Personen",
  "2024",
  "-",
  0,
  -4,
  NaN,
  null,
  undefined,
  true,
  {},
  [],
  [null, {}],
])("%j says nothing about servings", (value) => expect(parseServings(value)).toBeNull());

test("long texts are quick", () => {
  const start = performance.now();
  for (const part of ["1", "1 ", "1-", "1 bis ", " ", "a", "1a", "9.", "&", "<b>", "pers", "pers.", "für ", "1/"]) parseServings(part.repeat(500_000));
  parseServings(Array(500_000).fill("x"));
  // Generous, for slow machines. With quadratic time, this would take minutes.
  expect(performance.now() - start).toBeLessThan(15_000);
}, 60_000);
