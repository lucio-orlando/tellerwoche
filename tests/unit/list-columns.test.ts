import { describe, expect, test } from "vitest";
import { inColumns, lastOfFirst, splitFor } from "@/app/(app)/einkauf/columns";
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

  test("have the own items always in the same one, so that what somebody types there is not lost", () => {
    expect(columnsOf([group("own", 4)], null)).toEqual([[], ["own"]]);
    expect(columnsOf([group(ONE!, 1), group("own", 4)], ONE!)).toEqual([[ONE], ["own"]]);
  });
});

describe("the split into two columns", () => {
  const alone = [group("own", 4)];
  const few = [group(ONE!, 1), group(THREE!, 1), group("own", 4)];
  const many = [group(ONE!, 9), group(TWO!, 9), group(THREE!, 9), group(FOUR!, 5)];

  test("stays as long as a department is open", () => {
    const split = splitFor(few, null);
    expect(split.last).toBe(THREE);
    expect(splitFor(many, split)).toBe(split);
  });

  test("is made anew for the departments that come after there was none", () => {
    const split = splitFor(alone, splitFor(few, null));
    expect(split.last).toBeNull();
    expect(splitFor(alone, split)).toBe(split);
    expect(splitFor(many, split).last).toBe(TWO);
  });

  test("has the own items on the left only until the first department comes", () => {
    const start = splitFor(alone, null);
    expect(start.isOwnOnLeft).toBe(true);
    const then = splitFor(few, start);
    expect(then.isOwnOnLeft).toBe(false);
    expect(splitFor(alone, then).isOwnOnLeft).toBe(false);
  });
});
