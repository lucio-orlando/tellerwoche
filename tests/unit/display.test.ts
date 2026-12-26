import { describe, expect, test } from "vitest";
import { displayAmount, displayRoughly } from "@/domain/display";
import type { Portion } from "@/domain/units";

const GERMAN = { locale: "de-CH", piece: { one: "{count} Stück", other: "{count} Stück" } } as const;
const ENGLISH = { locale: "en", piece: { one: "{count} piece", other: "{count} pieces" } } as const;
const SPANISH = { locale: "es", piece: { one: "{count} unidad", other: "{count} unidades" } } as const;
const ONION: Portion[] = [{ unit: "el", grams: 10 }, { unit: "stueck", grams: 100 }];

describe("a weight", () => {
  test.each([
    [0, "0 g"],
    [0.001, "< 0.1 g"],
    [0.04, "< 0.1 g"],
    [0.05, "0.1 g"],
    [0.5, "0.5 g"],
    [2.46, "2.5 g"],
    [9.96, "10 g"],
    [12.4, "12 g"],
    [250, "250 g"],
    [999.4, "999 g"],
    [999.6, "1 kg"],
    [1000, "1 kg"],
    [1500, "1.5 kg"],
    [1234, "1.23 kg"],
    [1_250_000, "1’250 kg"],
  ])("of %d g is %s", (grams, expected) => {
    expect(displayAmount(grams, [], GERMAN)).toBe(expected);
  });

  test("is written as in each language", () => {
    expect(displayAmount(1500, [], ENGLISH)).toBe("1.5 kg");
    expect(displayAmount(1500, [], SPANISH)).toBe("1,5 kg");
    expect(displayAmount(0.04, [], SPANISH)).toBe("< 0,1 g");
  });
});

test("roughly, only one of the two is said", () => {
  expect(displayRoughly(400, ONION, { ...GERMAN, about: "Ca. {amount}" })).toBe("4 Stück");
  expect(displayRoughly(250, [], { ...ENGLISH, about: "About {amount}" })).toBe("About 250 g");
  expect(displayRoughly(1500, ONION, { ...GERMAN, about: "Ca. {amount}" })).toBe("Ca. 1.5 kg");
  expect(displayRoughly(10, ONION, { ...GERMAN, about: "Ca. {amount}" })).toBe("Ca. 10 g");
});

describe("pieces", () => {
  test("come first if their weight is known, in each language", () => {
    expect(displayAmount(200, ONION, GERMAN)).toBe("2 Stück (200 g)");
    expect(displayAmount(200, ONION, ENGLISH)).toBe("2 pieces (200 g)");
    expect(displayAmount(100, ONION, ENGLISH)).toBe("1 piece (100 g)");
    expect(displayAmount(250, ONION, SPANISH)).toBe("2,5 unidades (250 g)");
  });

  test("are rounded to halves below three, and the weight stays as it is", () => {
    expect(displayAmount(130, ONION, GERMAN)).toBe("1.5 Stück (130 g)");
    expect(displayAmount(220, ONION, GERMAN)).toBe("2 Stück (220 g)");
    expect(displayAmount(25, ONION, GERMAN)).toBe("0.5 Stück (25 g)");
  });

  test("are whole from three on, as nobody says seven and a half potatoes", () => {
    expect(displayAmount(299, ONION, GERMAN)).toBe("3 Stück (299 g)");
    expect(displayAmount(330, ONION, GERMAN)).toBe("3 Stück (330 g)");
    expect(displayAmount(750, ONION, GERMAN)).toBe("8 Stück (750 g)");
    expect(displayAmount(1200, ONION, GERMAN)).toBe("12 Stück (1.2 kg)");
  });

  test("are left out above twelve, as nobody counts so many", () => {
    expect(displayAmount(1201, ONION, GERMAN)).toBe("1.2 kg");
    expect(displayAmount(450, [{ unit: "stueck", grams: 15 }], GERMAN)).toBe("450 g");
  });

  test("of eggs are counted whatever their number", () => {
    const egg: Portion[] = [{ unit: "stueck", grams: 55, isCounted: true }];
    expect(displayAmount(990, egg, GERMAN)).toBe("18 Stück (990 g)");
    expect(displayAmount(1000, egg, GERMAN)).toBe("18 Stück (1 kg)");
    expect(displayAmount(82.5, egg, GERMAN)).toBe("1.5 Stück (83 g)");
  });

  test("are left out if there is less than a quarter of one, or no weight for one", () => {
    expect(displayAmount(24, ONION, GERMAN)).toBe("24 g");
    expect(displayAmount(0, ONION, GERMAN)).toBe("0 g");
    expect(displayAmount(200, [{ unit: "bund", grams: 100 }], GERMAN)).toBe("200 g");
    expect(displayAmount(200, [{ unit: "stueck", grams: 0 }], GERMAN)).toBe("200 g");
  });
});
