import { describe, expect, test } from "vitest";
import { createScanGate } from "@/client/scanner/scan-gate";
import { seeded } from "./seeded";

type Frame = [codes: string, nowMs: number];

/** The codes that count, with the times at which they did. Every letter is a code. */
function counted(frames: Frame[]): string[] {
  const gate = createScanGate();
  return frames.flatMap(([codes, nowMs]) => gate([...codes], nowMs).map((code) => `${code} ${nowMs}`));
}

/** Frames 100 ms apart, which show the codes in turn. */
const frames = (from: number, to: number, ...codes: string[]): Frame[] =>
  Array.from({ length: (to - from) / 100 }, (_, i) => [codes[i % codes.length]!, from + i * 100]);

test("a code counts when it is read twice in a row", () => {
  expect(counted([["a", 0]])).toEqual([]);
  expect(counted([["a", 0], ["a", 100]])).toEqual(["a 100"]);
  expect(counted([["a", 0], ["", 100], ["a", 200]])).toEqual([]);
  expect(counted([["aa", 0]])).toEqual([]);
  expect(counted([["aa", 0], ["aa", 100]])).toEqual(["a 100"]);
});

test("a package held in view for 10 seconds counts once", () => {
  expect(counted(frames(0, 10_000, "a"))).toEqual(["a 100"]);
});

test("a package counts again after 1.5 seconds out of view", () => {
  const away = (ms: number) =>
    counted([...frames(0, 1000, "a"), ...frames(1000, 1000 + ms, ""), ...frames(1000 + ms, 3500, "a")]);
  expect(away(1500)).toEqual(["a 100"]);
  expect(away(1600)).toEqual(["a 100", "a 2700"]);
});

describe("several codes", () => {
  test("another one counts at once after two reads", () => {
    expect(counted([...frames(0, 500, "a"), ...frames(500, 1000, "b")])).toEqual(["a 100", "b 600"]);
  });

  test("in one frame are followed each on its own", () => {
    expect(counted(frames(0, 10_000, "ab"))).toEqual(["a 100", "b 100"]);
    expect(counted(frames(0, 10_000, "ab", "ba", "a", "ab"))).toEqual(["b 100", "a 100"]);
    const oneLeaves = [...frames(0, 1000, "ab"), ...frames(1000, 3000, "a"), ...frames(3000, 4000, "ab")];
    expect(counted(oneLeaves)).toEqual(["a 100", "b 100", "b 3100"]);
  });

  test("that alternate count nothing twice, and nothing at all if none is read twice in a row", () => {
    expect(counted(frames(0, 10_000, "a", "b"))).toEqual([]);
    expect(counted(frames(0, 10_000, "a", "a", "b"))).toEqual(["a 100"]);
    // Even a misread that is repeated counts once at most.
    expect(counted(frames(0, 10_000, "a", "a", "b", "b"))).toEqual(["a 100", "b 300"]);
  });

  test("held before a slow phone that misses half of them count once", () => {
    const random = seeded(19);
    for (let run = 0; run < 500; run++) {
      const missed: Record<string, number> = { a: 0, b: 0 };
      // At 3 frames per second, 5 frames without a code are 1.3 seconds.
      const isRead = (code: string) => {
        missed[code] = random() < 0.5 && missed[code]! < 5 ? missed[code]! + 1 : 0;
        return missed[code] === 0;
      };
      const slow = Array.from({ length: 60 }, (_, i): Frame => [["a", "b"].filter(isRead).join(""), i * 333]);
      const codes = counted(slow).map((result) => result[0]);
      expect(codes.sort(), JSON.stringify(slow)).toEqual(["a", "b"]);
    }
  });
});

test("missed frames count nothing twice", () => {
  expect(counted(frames(0, 10_000, "a", "a", ""))).toEqual(["a 100"]);
  expect(counted([...frames(0, 1000, "a"), ["", 1000], ...frames(1100, 5000, "a")])).toEqual(["a 100"]);
});

test("a camera that stands still for a while is no proof that the package was gone", () => {
  const held: Frame[] = [["a", 0], ["a", 100]];
  const again: Frame[] = [["a", 8000], ["a", 8100]];
  expect(counted([...held, ...again])).toEqual(["a 100"]);
  expect(counted([...held, ["", 200], ...again])).toEqual(["a 100"]);
  expect(counted([...held, ["", 200], ["", 5200], ...again])).toEqual(["a 100"]);
  expect(counted([...held, ["", 5200], ["", 5300], ...again])).toEqual(["a 100"]);
  // Two stalls count for half a second each.
  const twice: Frame[] = [["", 200], ["", 3000], ["", 6000], ["", 6400]];
  expect(counted([...held, ...twice, ...again])).toEqual(["a 100"]);
  expect(counted([...held, ...twice, ["", 6500], ...again])).toEqual(["a 100", "a 8100"]);
});

test("a very slow phone still notices that the package is gone", () => {
  const slow = ["a", "a", "", "", "", "", "a", "a"].map((codes, i): Frame => [codes, i * 1000]);
  expect(counted(slow)).toEqual(["a 1000", "a 7000"]);
});

test("a clock that stands still or goes back counts nothing twice", () => {
  const still = [...frames(0, 1000, "a"), ...frames(0, 3000, ""), ...frames(0, 1000, "a")];
  expect(counted(still.map(([codes]) => [codes, 5000]))).toEqual(["a 5000"]);
  expect(counted([["a", 9000], ["a", 9100], ["", 9200], ["", 100], ["a", 200], ["a", 300]])).toEqual(["a 9100"]);
});

describe("a doubtful code", () => {
  /** Every letter is a picture: "a" is sure, "?" is the same code in doubt, and "-" shows nothing. */
  const countedAt = (pictures: string) => {
    const gate = createScanGate();
    return [...pictures].flatMap((picture, i) =>
      gate(picture === "-" ? [] : ["a"], i * 100, picture === "?" ? ["a"] : []).map(() => i),
    );
  };

  test("needs three reads in a row", () => {
    expect(countedAt("??")).toEqual([]);
    expect(countedAt("???")).toEqual([2]);
    expect(countedAt("??-??-???")).toEqual([8]);
  });

  test("counts as soon as a later read is sure", () => {
    expect(countedAt("?a")).toEqual([1]);
    expect(countedAt("a?")).toEqual([]);
    expect(countedAt("a??")).toEqual([2]);
  });

  test("counts once while it is held", () => {
    expect(countedAt("?".repeat(100))).toEqual([2]);
    expect(countedAt("aa???a??aa")).toEqual([1]);
  });
});

test("every gate has its own memory", () => {
  const [first, second] = [createScanGate(), createScanGate()];
  first(["a"], 0);
  expect(second(["a"], 100)).toEqual([]);
  expect(first(["a"], 100)).toEqual(["a"]);
});
