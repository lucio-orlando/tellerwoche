import { expect, test } from "vitest";
import { initialOf } from "@/domain/initial";

test.each([
  ["anna", "A"],
  ["Beat", "B"],
  ["élodie", "É"],
  // The same letter, written as an e and an accent of its own.
  ["e\u0301lodie", "E\u0301"],
  ["  zoe", "Z"],
  // Several parts that are one picture together.
  ["👩‍🍳 Mia", "👩‍🍳"],
  ["🇨🇭 Urs", "🇨🇭"],
  ["  ", ""],
])("%j starts with %j", (name, initial) => {
  expect(initialOf(name)).toBe(initial);
});
