import { expect, test } from "vitest";
import { readLine } from "@/domain/ingredient-line";
import type { Portion } from "@/domain/units";
import { weighWritten } from "@/domain/written-weight";

const TOMATOES: Portion[] = [{ unit: "dose", grams: 400 }];
const COCONUT_MILK: Portion[] = [{ unit: "ml", grams: 1.02 }, ...TOMATOES];
const CHICKPEAS: Portion[] = [{ unit: "dose", grams: 250 }];

const BREASTS: Portion[] = [{ unit: "stueck", grams: 150 }];

/** The amount, "?" where a person has to look, and "liquid" where the line gives more than what counts. */
function weigh(line: string, portions: Portion[]): string | null {
  const written = weighWritten(readLine(line), portions);
  if (!written) return null;
  const amount = [...new Set([written.quantity!.min, written.quantity!.max])].join("-");
  return `${amount} ${written.unit}${written.isSure ? "" : " ?"}${written.includesLiquid ? " liquid" : ""}`;
}

test.each<[string, Portion[], string | null]>([
  // The usual size, half and double, each within 15 %.
  ["1 Dose (400 g)", TOMATOES, "400 g"], ["1 Dose (200 g)", TOMATOES, "200 g"], ["1 Dose (800 g)", TOMATOES, "800 g"],
  ["1 Dose (340 g)", TOMATOES, "340 g"], ["1 Dose (460 g)", TOMATOES, "460 g"], ["1 Dose (920 g)", TOMATOES, "920 g"],
  ["1 Dose (500 g)", TOMATOES, "500 g ?"], ["1 Dose (300 g)", TOMATOES, "300 g ?"], ["1 Dose (1 kg)", TOMATOES, "1 kg ?"],
  ["1 Dose (400 ml)", COCONUT_MILK, "400 ml"], ["1 Dose (4 dl)", TOMATOES, "4 dl"],
  ["3 Dosen à 400 g", TOMATOES, "1200 g"], ["1-2 Dosen à 400 g", TOMATOES, "400-800 g"],
  ["2 Dosen, insgesamt 800 g", TOMATOES, "800 g"], ["800 g (2 Dosen)", TOMATOES, "800 g"],
  // Drained goods. Twice their weight can be one can with the liquid.
  ["1 Dose (240 g)", CHICKPEAS, "240 g"], ["1 Dose (125 g)", CHICKPEAS, "125 g"],
  ["1 Dose (400 g)", CHICKPEAS, "250 g ? liquid"], ["1 Dose (500 g)", CHICKPEAS, "250 g ? liquid"],
  ["1-2 Dosen à 400 g", CHICKPEAS, "250-500 g ? liquid"], ["1 Dose (425 ml)", CHICKPEAS, "250 g ? liquid"],
  ["1 Dose (180 g)", CHICKPEAS, "180 g ?"],
  ["1 Dose (400 g)", [], "400 g ?"],
  // Pieces: together or each, or nobody knows.
  ["4 Stück (600 g)", BREASTS, "600 g"], ["4-6 Stück (750 g)", BREASTS, "750 g"], ["4 (150 g)", BREASTS, "600 g ?"],
  ["2 (200 g)", BREASTS, "200 g ?"], ["4 (3 kg)", BREASTS, "3 kg ?"], ["4 (600 g)", [], "600 g ?"],
  // About something else.
  ["1 Dose", CHICKPEAS, null], ["400 g", CHICKPEAS, null], ["1 Packung (400 g)", CHICKPEAS, null],
  ["2 Dosen (400 g)", TOMATOES, null], ["½ Dose (400 g)", TOMATOES, null],
])("%j for %j is %s", (line, portions, expected) => expect(weigh(`${line}, X`, portions)).toBe(expected));
