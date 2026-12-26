import { describe, expect, test } from "vitest";
import { isExtendable, suggestedEnd } from "@/domain/list-days";

const WEDNESDAY = "2026-12-30";
const FRIDAY = "2027-01-01";
const MONDAY = "2027-01-04";

describe("the last day suggested for a list", () => {
  test("is the last planned day of the week", () => {
    expect(suggestedEnd(["2026-12-30", "2027-01-02", "2027-01-05"], WEDNESDAY)).toBe("2027-01-02");
    expect(suggestedEnd(["2027-01-04", "2027-01-07", "2027-01-11"], MONDAY)).toBe("2027-01-07");
  });

  test("goes on to the end of the next week for whoever shops at the weekend", () => {
    expect(suggestedEnd(["2027-01-01", "2027-01-05", "2027-01-10", "2027-01-11"], FRIDAY)).toBe("2027-01-10");
    expect(suggestedEnd(["2027-01-02"], FRIDAY)).toBe("2027-01-02");
  });

  test("is a Sunday if nothing is planned until then", () => {
    expect(suggestedEnd([], WEDNESDAY)).toBe("2027-01-03");
    expect(suggestedEnd(["2027-01-20"], FRIDAY)).toBe("2027-01-10");
    expect(suggestedEnd([], "2027-01-03")).toBe("2027-01-10");
  });

  test("is never before the first day", () => {
    expect(suggestedEnd(["2026-12-28"], WEDNESDAY)).toBe("2027-01-03");
  });
});

test("a list can grow for six days after the one on which it was made", () => {
  expect(isExtendable(WEDNESDAY, WEDNESDAY)).toBe(true);
  expect(isExtendable(WEDNESDAY, "2027-01-05")).toBe(true);
  expect(isExtendable(WEDNESDAY, "2027-01-06")).toBe(false);
});
