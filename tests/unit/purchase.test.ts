import { describe, expect, test } from "vitest";
import { sumGrams } from "@/domain/grams";
import { countPurchases, type Scan, type Tick } from "@/domain/purchase";
import { seeded } from "./seeded";

const SATURDAY = new Date("2026-12-26T14:00:00Z");
const later = (hours: number) => new Date(SATURDAY.getTime() + hours * 3_600_000);

const tick = (grams: number, more: Partial<Tick> = {}): Tick => ({
  id: crypto.randomUUID(), listId: "list", at: SATURDAY, grams, isAssumed: false, afterScan: 0, ...more,
});
const assumed = (grams: number, more: Partial<Tick> = {}) => tick(grams, { isAssumed: true, ...more });
const scans = (...packages: number[]): Scan[] =>
  packages.map((grams, i) => ({ id: `scan ${i + 1}`, listId: "list", at: later(1), grams, seq: i + 1 }));

/** What each tick counts for, and the scans that count by themselves. */
function count(ticks: Tick[], packages: Scan[], looks: Date[] = []) {
  const { ticks: amounts, partOf } = countPurchases(ticks, packages, looks);
  const alone = packages.filter(({ id }) => partOf.get(id)!.length === 0).map(({ grams }) => grams);
  return { ticks: ticks.map(({ id }) => amounts.get(id)), alone };
}

describe("a tick whose amount nobody said", () => {
  test("counts as it is until a package is scanned", () => {
    expect(count([assumed(300)], [])).toEqual({ ticks: [300], alone: [] });
  });

  test("is replaced by the first package, larger or smaller, and the next ones add up", () => {
    expect(count([assumed(300)], scans(500))).toEqual({ ticks: [500], alone: [] });
    expect(count([assumed(300)], scans(200))).toEqual({ ticks: [200], alone: [] });
    expect(count([assumed(300)], scans(500, 500))).toEqual({ ticks: [500], alone: [500] });
  });

  test("is replaced together with others, as nobody knows which package is for which", () => {
    expect(count([assumed(300), assumed(200)], scans(1000))).toEqual({ ticks: [600, 400], alone: [] });
    const thirds = count([assumed(1), assumed(1), assumed(1)], scans(100));
    expect(sumGrams(thirds.ticks.map((grams) => grams!))).toBe(100);
  });

  test("counts for something, however small its part is", () => {
    const { ticks } = count([assumed(10_000_000), assumed(0.001)], scans(0.1));
    expect(ticks.every((grams) => grams! > 0)).toBe(true);
  });
});

describe("a tick with an amount that somebody said", () => {
  test("counts with that amount until the packages are more", () => {
    expect(count([tick(1000)], scans(500))).toEqual({ ticks: [1000], alone: [] });
    expect(count([tick(1000)], scans(500, 500))).toEqual({ ticks: [1000], alone: [] });
    expect(count([tick(1000)], scans(500, 600))).toEqual({ ticks: [1100], alone: [] });
    expect(count([tick(1000)], scans(500, 500, 400))).toEqual({ ticks: [1000], alone: [400] });
  });

  test("comes first beside one that is assumed, which only goes when there are more packages", () => {
    const both = [assumed(300), tick(700)];
    expect(count(both, scans(500))).toEqual({ ticks: [300, 700], alone: [] });
    expect(count(both, scans(500, 700))).toEqual({ ticks: [500, 700], alone: [] });
    expect(count(both, scans(1000))).toEqual({ ticks: [300, 700], alone: [] });
  });
});

describe("a package belongs to a tick", () => {
  test("only if it was scanned afterwards", () => {
    expect(count([assumed(500, { afterScan: 1 })], scans(500))).toEqual({ ticks: [500], alone: [500] });
    expect(count([assumed(500, { afterScan: 1 })], scans(500, 700))).toEqual({ ticks: [700], alone: [500] });
  });

  test("of the same list, however long ago", () => {
    const [late] = scans(500);
    expect(count([assumed(300)], [{ ...late!, at: later(200) }])).toEqual({ ticks: [500], alone: [] });
  });

  test("of another list only within a day, for somebody who starts the next list before unpacking", () => {
    const onNext = (hours: number): Scan[] => scans(500).map((scan) => ({ ...scan, listId: "next", at: later(hours) }));
    expect(count([assumed(300)], onNext(23))).toEqual({ ticks: [500], alone: [] });
    expect(count([assumed(300)], onNext(24))).toEqual({ ticks: [300], alone: [500] });
    expect(count([assumed(300)], [{ ...onNext(23)[0]!, listId: null }])).toEqual({ ticks: [500], alone: [] });
  });
});

describe("a look at the stock before everything is scanned", () => {
  const at = (hours: number, seq: number): Scan => ({ ...scans(500)[0]!, id: `scan ${seq}`, at: later(hours), seq });

  test("has seen all packages of that day, so they count with the tick", () => {
    expect(count([assumed(300)], [at(2, 1), at(2, 2)], [later(1)])).toEqual({ ticks: [1000], alone: [] });
    expect(count([tick(500)], [at(2, 1), at(2, 2)], [later(1)])).toEqual({ ticks: [1000], alone: [] });
    // Between the packages, it can have seen the second one as well.
    expect(count([assumed(300)], [at(1, 1), at(3, 2)], [later(2)])).toEqual({ ticks: [1000], alone: [] });
  });

  test("says nothing about a package if it was before the tick or after the package", () => {
    for (const look of [later(-1), later(3)]) {
      expect(count([assumed(300)], [at(2, 1), at(2, 2)], [look])).toEqual({ ticks: [500], alone: [500] });
    }
  });

  test("says nothing about a package of another day", () => {
    expect(count([assumed(300)], [at(2, 1), at(24, 2)], [later(1)])).toEqual({ ticks: [500], alone: [500] });
  });

  test("says nothing about a package that was scanned before the tick", () => {
    expect(count([assumed(300, { afterScan: 1 })], [at(2, 1)], [later(1)])).toEqual({ ticks: [300], alone: [500] });
  });

  test("counts them with the last tick before it", () => {
    const ticks = [tick(100), tick(100, { at: later(1) }), tick(100, { at: later(3), afterScan: 3 })];
    expect(count(ticks, [at(3, 1), at(3, 2)], [later(2)])).toEqual({ ticks: [100, 900, 100], alone: [] });
  });
});

test("says which ticks a package belongs to", () => {
  const [one, two] = [tick(300), assumed(200)];
  const { partOf } = countPurchases([two, one], scans(200, 200, 50), []);
  expect(partOf).toEqual(new Map([["scan 1", [one.id]], ["scan 2", [one.id, two.id]], ["scan 3", []]]));
});

describe("any household", () => {
  type Step = { said: number } | { assumed: number } | { scanned: number };

  /** What a person would work out: what is ticked and not scanned yet, and all in all. */
  function byHand(steps: Step[]): number {
    let [total, said, guessed] = [0, 0, 0];
    for (const step of steps) {
      if ("said" in step) [total, said] = [total + step.said, said + step.said];
      else if ("assumed" in step) [total, guessed] = [total + step.assumed, guessed + step.assumed];
      else {
        const beyond = Math.max(0, step.scanned - said);
        said = Math.max(0, said - step.scanned);
        if (beyond > 0) [total, guessed] = [total + beyond - guessed, 0];
      }
    }
    return total;
  }

  function byRule(steps: Step[]): number {
    const [ticks, packages]: [Tick[], Scan[]] = [[], []];
    for (const step of steps) {
      if ("scanned" in step) packages.push({ id: `${packages.length}`, listId: "list", at: SATURDAY, grams: step.scanned, seq: packages.length + 1 });
      else ticks.push(tick("said" in step ? step.said : step.assumed, { isAssumed: "assumed" in step, afterScan: packages.length }));
    }
    const { ticks: amounts, partOf } = countPurchases(ticks, packages, []);
    expect([...amounts.values()].every((grams) => grams > 0)).toBe(true);
    return sumGrams([...amounts.values(), ...packages.filter(({ id }) => partOf.get(id)!.length === 0).map(({ grams }) => grams)]);
  }

  test("counts each purchase once, also without any one of the packages", () => {
    const random = seeded(18);
    const upTo = (max: number) => Math.floor(random() * (max + 1));
    for (let run = 0; run < 2000; run++) {
      const steps = Array.from({ length: upTo(8) }, (): Step => {
        const grams = 1 + upTo(9);
        return ([{ said: grams }, { assumed: grams }, { scanned: grams }, { scanned: grams }] as const)[upTo(3)]!;
      });
      expect(byRule(steps), JSON.stringify(steps)).toBeCloseTo(byHand(steps), 2);
      for (const [i, step] of steps.entries()) {
        const others = steps.toSpliced(i, 1);
        if ("scanned" in step) expect(byRule(others), JSON.stringify(others)).toBeCloseTo(byHand(others), 2);
      }
      const [ticked, scanned] = [steps.flatMap((step) => Object.entries(step).filter(([kind]) => kind !== "scanned")), steps.flatMap((step) => ("scanned" in step ? step.scanned : []))];
      expect(byRule(steps)).toBeLessThanOrEqual(sumGrams([...ticked.map(([, grams]) => grams as number), ...scanned]) + 0.01);
    }
  });
});
