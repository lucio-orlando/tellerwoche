import { expect, test } from "vitest";
import { addressOf, placeIn, turned } from "@/app/(cooking)/place";
import { startOf } from "@/app/(cooking)/start-of";

test("turning goes from the ingredients through the steps to the plates, and no further", () => {
  expect([0, 1, 2].map((place) => turned(place, 1, 2))).toEqual([1, 2, "end"]);
  expect(turned("end", 1, 2)).toBe("end");
  expect(([0, 1, 2, "end"] as const).map((place) => turned(place, -1, 2))).toEqual([0, 0, 1, 2]);
  expect(turned(0, 1, 0)).toBe("end");
  expect(turned("end", -1, 0)).toBe(0);
});

test("a recipe that gains or loses steps leaves everybody where they are, as far as there is such a step", () => {
  expect(placeIn("end", 9)).toBe("end");
  expect(placeIn(3, 9)).toBe(3);
  expect(placeIn(3, 2)).toBe(2);
  expect(placeIn(3, 0)).toBe(0);
});

test("the address holds the step, so that a phone that drops the page comes back to it", () => {
  expect(addressOf(0)).toBe("");
  expect(addressOf(3)).toBe("?schritt=3");
  expect(addressOf("end")).toBe("?schritt=anrichten");
  expect(addressOf(3, 6)).toBe("?schritt=3&portionen=6");
  expect(addressOf(0, 6)).toBe("?portionen=6");
});

test("and is read back", () => {
  expect(startOf({ schritt: "3", portionen: "6" })).toEqual({ place: 3, servings: 6 });
  expect(startOf({ schritt: "anrichten" })).toEqual({ place: "end", servings: undefined });
  expect(startOf({})).toEqual({ place: 0, servings: undefined });
});

test("nonsense starts at the beginning", () => {
  for (const schritt of ["-1", "1.5", "x", "", ["1", "2"], "1e9"]) expect(startOf({ schritt }).place).toBe(0);
  for (const portionen of ["0", "-3", "2.5", "1000", "x"]) expect(startOf({ portionen }).servings).toBeUndefined();
});
