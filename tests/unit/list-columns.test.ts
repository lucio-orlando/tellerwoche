import { describe, expect, test } from "vitest";
import { inColumns, lastOfFirst } from "@/app/(app)/einkauf/columns";
import type { GroupKey } from "@/app/(app)/einkauf/rows";
import { SECTIONS } from "@/domain/food";

const [ONE, TWO, THREE, FOUR] = SECTIONS;
const group = (key: GroupKey, count: number) => ({ key, ids: Array.from({ length: count }, (_, at) => `${key}-${at}`) });
const keysOf = (groups: { key: GroupKey }[]) => groups.map(({ key }) => key);
const columnsOf = (groups: ReturnType<typeof group>[], last: Parameters<typeof inColumns>[1]) => {
  const { first, second } = inColumns(groups, last, [...SECTIONS]);
  return [keysOf(first), keysOf(second)];
};

describe("the two columns of a wide screen", () => {
  test("are about equally long, in the order of the shop", () => {
    expect(lastOfFirst([group(ONE!, 9), group(TWO!, 2), group(THREE!, 5), group(FOUR!, 2)])).toBe(ONE);
    expect(lastOfFirst([group(ONE!, 2), group(TWO!, 2), group(THREE!, 5), group(FOUR!, 2)])).toBe(TWO);
  });

  test("count the own items at the end", () => {
    expect(lastOfFirst([group(ONE!, 3), group(TWO!, 3), group("own", 9)])).toBe(TWO);
  });

  test("begin with a single department on the left", () => {
    expect(lastOfFirst([group(ONE!, 1)])).toBe(ONE);
  });

  test("keep every department where it is when others come, go or come back", () => {
    expect(columnsOf([group(ONE!, 9), group(THREE!, 5), group("own", 1)], ONE!)).toEqual([[ONE], [THREE, "own"]]);
    expect(columnsOf([group(THREE!, 5), group("own", 12)], ONE!)).toEqual([[], [THREE, "own"]]);
    expect(columnsOf([group(ONE!, 1), group(TWO!, 1), group(THREE!, 5)], ONE!)).toEqual([[ONE], [TWO, THREE]]);
  });

  test("give the own items the left one as long as there is no department", () => {
    expect(lastOfFirst([group("own", 4)])).toBeNull();
    expect(columnsOf([group("own", 4)], null)).toEqual([["own"], []]);
  });
});
