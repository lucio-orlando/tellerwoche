import { expect, test } from "vitest";
import { readLine } from "@/domain/ingredient-line";
import { type Weighable, weighWritten } from "@/domain/written-weight";

const TOMATOES: Weighable = { portions: [{ unit: "dose", grams: 400 }], canContent: "whole" };
const COCONUT_MILK: Weighable = { portions: [{ unit: "ml", grams: 1.02 }, ...TOMATOES.portions], canContent: "whole" };
const CHICKPEAS: Weighable = { portions: [{ unit: "dose", grams: 250 }], canContent: "drained" };
const TUNA: Weighable = { portions: [{ unit: "dose", grams: 112 }], canContent: "drained" };
const HONEY: Weighable = { portions: [], canContent: "noLiquid" };
/** With a can that a household has weighed itself. */
const MUSHROOMS: Weighable = { portions: [{ unit: "dose", grams: 115 }], canContent: null };
const UNKNOWN: Weighable = { portions: [], canContent: null };

const BREASTS: Weighable = { portions: [{ unit: "stueck", grams: 150 }], canContent: null };

/** The amount, "?" where a person has to look, and "liquid" where the line gives more than what counts. */
function weigh(line: string, food: Weighable, isConfirmed = false): string | null {
  const written = weighWritten(readLine(line), food, isConfirmed);
  if (!written) return null;
  const amount = [...new Set([written.quantity!.min, written.quantity!.max])].join("-");
  return `${amount} ${written.unit}${written.isSure ? "" : " ?"}${written.includesLiquid ? " liquid" : ""}`;
}

test.each<[string, Weighable, string | null]>([
  // The usual size, half and double, each within 15 %.
  ["1 Dose (400 g)", TOMATOES, "400 g"], ["1 Dose (200 g)", TOMATOES, "200 g"], ["1 Dose (800 g)", TOMATOES, "800 g"],
  ["1 Dose (340 g)", TOMATOES, "340 g"], ["1 Dose (460 g)", TOMATOES, "460 g"], ["1 Dose (920 g)", TOMATOES, "920 g"],
  ["1 Dose (500 g)", TOMATOES, "500 g ?"], ["1 Dose (300 g)", TOMATOES, "300 g ?"], ["1 Dose (1 kg)", TOMATOES, "1 kg ?"],
  ["1 Dose (400 ml)", COCONUT_MILK, "400 ml"], ["1 Dose (4 dl)", TOMATOES, "4 dl"],
  ["3 Dosen à 400 g", TOMATOES, "1200 g"], ["1-2 Dosen à 400 g", TOMATOES, "400-800 g"],
  ["2 Dosen, insgesamt 800 g", TOMATOES, "800 g"], ["800 g (2 Dosen)", TOMATOES, "800 g"],
  // Drained goods: within 8 % of the usual weight, if the line calls it the drained weight and nothing is small.
  ["1 Dose (240 g Abtropfgewicht)", CHICKPEAS, "240 g"], ["1 Dose (270 g), Abtropfgewicht", CHICKPEAS, "270 g"], ["1 can (230 g drained weight)", CHICKPEAS, "230 g"],
  ["2 Dosen à 240 g Abtropfgewicht", CHICKPEAS, "480 g"], ["1 Dose (240 g, abgetropft gewogen)", CHICKPEAS, "240 g"],
  // "Drained" can also be what to do with the can.
  ["1 Dose (240 g), abgetropft", CHICKPEAS, "240 g ?"], ["1 Dose (240 g abgetropft)", CHICKPEAS, "240 g ?"], ["1 can (230 g), drained", CHICKPEAS, "230 g ?"],
  ["1 Dose (240 g)", CHICKPEAS, "240 g ?"], ["1 Dose (270 g)", CHICKPEAS, "270 g ?"], ["1 Dose (230 g)", CHICKPEAS, "230 g ?"],
  ["1 kleine Dose (240 g), abgetropft", CHICKPEAS, "140 g ? liquid"], ["1 Dose (400 g), abgetropft", CHICKPEAS, "250 g ? liquid"],
  // The drained weight itself is never made smaller.
  ["1 Dose (400 g, Abtropfgewicht 240 g)", CHICKPEAS, "240 g"], ["2 Dosen à 400 g (240 g abgetropft)", CHICKPEAS, "480 g"],
  ["1 Dose (800 g, Abtropfgewicht 480 g)", CHICKPEAS, "480 g"], ["1 kleine Dose (Abtropfgewicht 130 g)", CHICKPEAS, "130 g ?"],
  ["1 Dose (Abtropfgewicht 240 g)", UNKNOWN, "240 g"], ["1 Glas (300 g, Abtropfgewicht 160 g)", UNKNOWN, "160 g"],
  ["2 Dosen à 480 g Abtropfgewicht", CHICKPEAS, "960 g ?"], ["1 Dose (800 g, Abtropfgewicht)", UNKNOWN, "800 g"],
  // Where the liquid counts as well, it is not the whole can.
  ["1 Dose (240 g), Abtropfgewicht", TOMATOES, "240 g ?"], ["1 Dose (400 g, Abtropfgewicht 240 g)", TOMATOES, null],
  // Of several cans, it is the weight of all of them if only that is usual. Of two, it can be that of a big one.
  ["3 Dosen (Abtropfgewicht 720 g)", CHICKPEAS, "720 g"], ["2 Dosen (Abtropfgewicht 480 g)", CHICKPEAS, "480 g ?"],
  ["2 grosse Dosen (800 g, Abtropfgewicht 480 g)", CHICKPEAS, "480 g ?"], ["2 Dosen (850 ml, Abtropfgewicht 530 g)", CHICKPEAS, "530 g ?"],
  ["3 grosse Dosen (Abtropfgewicht 720 g)", CHICKPEAS, "720 g ?"], ["3 large tins (drained weight 720 g)", CHICKPEAS, "720 g ?"],
  ["3 latas grandes (peso escurrido 720 g)", CHICKPEAS, "720 g ?"],
  ["2 Dosen (Abtropfgewicht 240 g)", CHICKPEAS, "480 g ?"], ["2 Dosen (Abtropfgewicht 350 g)", CHICKPEAS, null],
  ["2 Dosen (480 g abgetropft)", CHICKPEAS, null], ["2 kleine Dosen (Abtropfgewicht 240 g)", CHICKPEAS, null],
  ["2 Dosen (Abtropfgewicht 800 g)", TOMATOES, null], ["2 Dosen (Abtropfgewicht 480 g)", UNKNOWN, null],
  // The same size twice.
  ["2 x 400g/14oz tins", TOMATOES, "800 g"], ["2 x 14oz/400g tins", TOMATOES, "800 g"], ["2 x 400g/14oz tins, drained", CHICKPEAS, "500 g ? liquid"],
  // A weight from a can can be that of the can.
  ["240 g aus der Dose", CHICKPEAS, "240 g ?"], ["240 g aus der Dose, abgetropft", CHICKPEAS, "240 g ?"], ["240 g aus der Dose (Abtropfgewicht)", CHICKPEAS, "240 g"],
  ["400 g aus der Dose, abgetropft", CHICKPEAS, "400 g ?"], ["480 g aus der Dose (Abtropfgewicht)", CHICKPEAS, "480 g"],
  ["200 g aus der Dose", MUSHROOMS, "200 g ?"], ["200 g aus der Dose (Abtropfgewicht)", UNKNOWN, "200 g"], ["330 ml aus der Dose", UNKNOWN, null],
  ["400 g aus der Dose", TOMATOES, null], ["3 EL aus der Dose", CHICKPEAS, null],
  ["1 kleine Dose (240 g)", CHICKPEAS, "140 g ? liquid"], ["2 kleine Dosen à 250 g", CHICKPEAS, "300 g ? liquid"],
  // Else the usual weight if that is likely, or 60 % of the written one.
  ["1 Dose (285 g)", CHICKPEAS, "250 g ? liquid"], ["1 Dose (225 g)", CHICKPEAS, "140 g ? liquid"],
  ["1 Dose (215 g)", CHICKPEAS, "130 g ? liquid"], ["1 Dose (125 g)", CHICKPEAS, "80 g ? liquid"],
  ["1 Dose (800 g)", CHICKPEAS, "480 g ? liquid"], ["2 Dosen à 800 g", CHICKPEAS, "960 g ? liquid"],
  ["1 Dose (400 g)", CHICKPEAS, "250 g ? liquid"], ["1 Dose (500 g)", CHICKPEAS, "250 g ? liquid"],
  ["1-2 Dosen à 400 g", CHICKPEAS, "250-500 g ? liquid"], ["1 Dose (425 ml)", CHICKPEAS, "250 g ? liquid"],
  // Without liquid, every weight is right.
  ["1 Glas (500 g)", HONEY, "500 g"], ["2 kleine Gläser à 125 g", HONEY, "250 g"], ["2 Gläser (500 g)", HONEY, null],
  ["1 Dose (810 g, Abtropfgewicht 770 g)", HONEY, "770 g"], ["2 Dosen (je 810 g, Abtropfgewicht 770 g)", HONEY, "1540 g"],
  // Nobody knows whether there is any.
  ["1 Dose (115 g)", MUSHROOMS, "115 g ?"], ["1 Dose (115 g), abgetropft", MUSHROOMS, "115 g ?"], ["1 Dose (115 g Abtropfgewicht)", MUSHROOMS, "115 g"], ["1 Dose (230 g)", MUSHROOMS, "230 g ?"], ["1 Dose (400 g)", UNKNOWN, "400 g ?"],
  // Pieces: together or each, or nobody knows.
  ["4 Stück (600 g)", BREASTS, "600 g"], ["4-6 Stück (750 g)", BREASTS, "750 g"], ["4 (150 g)", BREASTS, "600 g ?"],
  ["2 (200 g)", BREASTS, "200 g ?"], ["4 (3 kg)", BREASTS, "3 kg ?"], ["4 (600 g)", UNKNOWN, "600 g ?"],
  // About something else.
  ["1 Dose", CHICKPEAS, null], ["400 g", CHICKPEAS, null], ["1 Packung (400 g)", CHICKPEAS, null],
  ["2 Dosen (400 g)", TOMATOES, null], ["½ Dose (400 g)", TOMATOES, null],
])("%j for %j is %s", (line, food, expected) => expect(weigh(`${line}, X`, food)).toBe(expected));

// Somebody has answered it. Only what can be the weight of a whole can stays a question, also of a small one.
test.each<[string, Weighable, string]>([
  ["200 g aus der Dose", MUSHROOMS, "200 g"], ["100 g aus dem Glas", UNKNOWN, "100 g"], ["150 g aus der Dose", CHICKPEAS, "150 g"],
  ["200 g aus der Dose", CHICKPEAS, "200 g ?"], ["215 g aus der Dose", CHICKPEAS, "215 g ?"], ["225 g aus der Dose", CHICKPEAS, "225 g ?"],
  ["80 g aus der Dose", TUNA, "80 g ?"], ["50 g aus der Dose", TUNA, "50 g"],
  ["240 g aus der Dose", CHICKPEAS, "240 g ?"], ["400 g aus der Dose", CHICKPEAS, "400 g ?"], ["800 g aus der Dose", CHICKPEAS, "800 g ?"],
])("%j for %j is %s once the food is confirmed", (line, food, expected) => expect(weigh(`${line}, X`, food, true)).toBe(expected));
