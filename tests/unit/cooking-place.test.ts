import { expect, test } from "vitest";
import { addressOf, startOf } from "@/app/(cooking)/place";

test("the address holds the step, so that a phone that drops the page comes back to it", () => {
  expect(addressOf({ place: 0, steps: 8 })).toBe("");
  expect(addressOf({ place: 3, steps: 8 })).toBe("?schritt=3");
  expect(addressOf({ place: 9, steps: 8 })).toBe("?schritt=anrichten");
  expect(addressOf({ place: 1, steps: 0 })).toBe("?schritt=anrichten");
  expect(addressOf({ place: 3, steps: 8, servings: 6 })).toBe("?schritt=3&portionen=6");
  expect(addressOf({ place: 0, steps: 8, servings: 6 })).toBe("?portionen=6");
});

test("and is read back", () => {
  expect(startOf({ schritt: "3", portionen: "6" }, 8)).toEqual({ place: 3, servings: 6 });
  expect(startOf({ schritt: "anrichten" }, 8)).toEqual({ place: 9, servings: undefined });
  expect(startOf({}, 8)).toEqual({ place: 0, servings: undefined });
});

test("nonsense starts at the beginning, and a step that is gone at the last one", () => {
  for (const schritt of ["-1", "1.5", "x", "", ["1", "2"], "1e9"]) expect(startOf({ schritt }, 8).place).toBe(0);
  expect(startOf({ schritt: "12" }, 8).place).toBe(8);
  expect(startOf({ schritt: "2" }, 0).place).toBe(0);
  for (const portionen of ["0", "-3", "2.5", "1000", "x"]) expect(startOf({ portionen }, 8).servings).toBeUndefined();
});
