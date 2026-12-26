import { describe, expect, test } from "vitest";
import { type Layout, layoutOf, rowsOf, withNewcomers } from "@/app/(app)/einkauf/rows";
import { itemOf } from "./shopping-items";

const layout = (...items: ReturnType<typeof itemOf>[]) => layoutOf(rowsOf(items));

describe("rows", () => {
  test("are one for each item, or for all items that belong together", () => {
    const rows = rowsOf([
      itemOf("salz-1", { row: "salz", mealIds: ["risotto"] }), itemOf("reis"), itemOf("salz-2", { row: "salz", mealIds: ["curry", "risotto"] }),
    ]);
    expect(rows.map(({ id, itemIds, mealIds }) => [id, itemIds, mealIds])).toEqual([
      ["salz-1", ["salz-1", "salz-2"], ["risotto", "curry"]],
      ["reis", ["reis"], []],
    ]);
  });
});

describe("the layout", () => {
  test("keeps the order of the shop, with own items last", () => {
    const all = layout(
      itemOf("lauch", { section: "gemuese_fruechte" }), itemOf("reis"), itemOf("kerzen", { origin: "manual", section: "sonstiges" }), itemOf("mehl"),
    );
    expect(all.open).toEqual([
      { key: "gemuese_fruechte", ids: ["lauch"] }, { key: "vorrat", ids: ["reis", "mehl"] }, { key: "own", ids: ["kerzen"] },
    ]);
    expect(all.settled).toEqual([]);
  });

  test("moves what is settled to the end, the latest first", () => {
    const at = (time: string) => ({ settled: { by: "Anna", at: `2026-12-30T${time}:00.000Z` } });
    const all = layout(itemOf("reis", { state: "bought", ...at("09:00") }), itemOf("mehl", { state: "have", ...at("09:05") }), itemOf("lauch"));
    expect(all).toEqual({ open: [{ key: "vorrat", ids: ["lauch"] }], settled: ["mehl", "reis"] });
  });

  test("takes in new own items at once, and nothing else before it is time", () => {
    const held: Layout = layout(itemOf("reis"));
    const rows = rowsOf([
      itemOf("mehl"), itemOf("reis", { state: "bought" }), itemOf("kerzen", { origin: "manual" }), itemOf("brot", { origin: "manual", state: "bought" }),
    ]);
    const with1 = withNewcomers(held, rows);
    expect(with1).toEqual({ open: [{ key: "vorrat", ids: ["reis"] }, { key: "own", ids: ["kerzen"] }], settled: [] });
    const more = rowsOf([itemOf("kerzen", { origin: "manual" }), itemOf("abfallsäcke", { origin: "manual" })]);
    expect(withNewcomers(with1, more).open.at(-1)).toEqual({ key: "own", ids: ["kerzen", "abfallsäcke"] });
  });
});
