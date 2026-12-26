import { expect, test } from "vitest";
import { createScanGate } from "@/client/scanner/scan-gate";

type Frame = [code: string | null, nowMs: number];

/** The codes that count, with the times at which they did. */
function counted(frames: Frame[]): Frame[] {
  const gate = createScanGate();
  return frames.flatMap(([code, nowMs]): Frame[] => {
    const result = gate(code, nowMs);
    return result === null ? [] : [[result, nowMs]];
  });
}

/** Frames 100 ms apart, which show the codes in turn. */
const frames = (from: number, to: number, ...codes: (string | null)[]): Frame[] =>
  Array.from({ length: (to - from) / 100 }, (_, i) => [codes[i % codes.length], from + i * 100]);

test("a code counts when it is read twice in a row", () => {
  expect(counted([["a", 0]])).toEqual([]);
  expect(counted([["a", 0], ["a", 100]])).toEqual([["a", 100]]);
  expect(counted([["a", 0], [null, 100], ["a", 200]])).toEqual([]);
  expect(counted([["a", 0], ["b", 100], ["a", 200]])).toEqual([]);
});

test("a package held in view for 10 seconds counts once", () => {
  expect(counted(frames(0, 10_000, "a"))).toEqual([["a", 100]]);
});

test("a package counts again after 1.5 seconds out of view", () => {
  const away = (ms: number) =>
    counted([...frames(0, 1000, "a"), ...frames(1000, 1000 + ms, null), ...frames(1000 + ms, 3500, "a")]);
  expect(away(1500)).toEqual([["a", 100]]);
  expect(away(1600)).toEqual([["a", 100], ["a", 2700]]);
});

test("another code counts at once after two reads", () => {
  expect(counted([...frames(0, 500, "a"), ...frames(500, 1000, "b")])).toEqual([["a", 100], ["b", 600]]);
});

test("a package counts again if another one was shown in between for long enough", () => {
  const shown = (ms: number) => {
    const all = [...frames(0, 500, "a"), ...frames(500, 500 + ms, "b"), ...frames(500 + ms, 4000, "a")];
    return counted(all).map(([code]) => code);
  };
  expect(shown(1000)).toEqual(["a", "b"]);
  expect(shown(2000)).toEqual(["a", "b", "a"]);
});

test("misreads that alternate with the right code count nothing twice", () => {
  expect(counted(frames(0, 10_000, "a", "b"))).toEqual([]);
  expect(counted(frames(0, 10_000, "a", "a", "b"))).toEqual([["a", 100]]);
  // Even a misread that is repeated counts once at most.
  expect(counted(frames(0, 10_000, "a", "a", "b", "b"))).toEqual([["a", 100], ["b", 300]]);
});

test("missed frames count nothing twice", () => {
  expect(counted(frames(0, 10_000, "a", "a", null))).toEqual([["a", 100]]);
  expect(counted([...frames(0, 1000, "a"), [null, 1000], ...frames(1100, 5000, "a")])).toEqual([["a", 100]]);
});

test("a camera that stands still for a while is no proof that the package was gone", () => {
  expect(counted([["a", 0], ["a", 100], ["a", 8000], ["a", 8100]])).toEqual([["a", 100]]);
  expect(counted([["a", 0], ["a", 100], [null, 200], ["a", 8000], ["a", 8100]])).toEqual([["a", 100]]);
});

test("a clock that stands still or goes back counts nothing twice", () => {
  const still = [...frames(0, 1000, "a"), ...frames(0, 3000, null), ...frames(0, 1000, "a")];
  expect(counted(still.map(([code]) => [code, 5000]))).toEqual([["a", 5000]]);
  expect(counted([["a", 9000], ["a", 9100], [null, 9200], [null, 100], ["a", 200], ["a", 300]])).toEqual([["a", 9100]]);
});

test("every gate has its own memory", () => {
  const [first, second] = [createScanGate(), createScanGate()];
  first("a", 0);
  expect(second("a", 100)).toBeNull();
  expect(first("a", 100)).toBe("a");
});
