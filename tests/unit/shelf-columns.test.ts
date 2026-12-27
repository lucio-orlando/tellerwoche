import { describe, expect, test } from "vitest";
import type { Group } from "@/app/(app)/vorrat/pantry-data";
import { endOfFirst } from "@/app/(app)/vorrat/shelf-columns";
import type { Section } from "@/domain/food";

const group = (section: Section, foods: number) => ({ section, foods: Array.from({ length: foods }) }) as Group;

describe("the two columns of the stock", () => {
  const groups = [group("gemuese_fruechte", 6), group("milch_eier", 3), group("vorrat", 4), group("getraenke", 2)];

  test("are about equally long", () => {
    expect(endOfFirst(0, groups)).toBe("milch_eier");
    expect(endOfFirst(0, [group("milch_eier", 2), group("brot", 1), group("vorrat", 5)])).toBe("brot");
  });

  test("count what runs out into the first one, above the sections", () => {
    expect(endOfFirst(0, [group("milch_eier", 3), group("brot", 3), group("vorrat", 5)])).toBe("brot");
    expect(endOfFirst(4, [group("milch_eier", 3), group("brot", 3), group("vorrat", 5)])).toBe("milch_eier");
  });

  test("have no end without a section", () => {
    expect(endOfFirst(3, [])).toBeNull();
  });
});
