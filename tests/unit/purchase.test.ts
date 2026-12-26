import { describe, expect, test } from "vitest";
import { sumGrams } from "@/domain/grams";
import { correctPurchase, countPurchases, keepParts, type Parts, type Scan, type Tick } from "@/domain/purchase";
import { seeded } from "./seeded";

const SATURDAY = new Date("2026-12-26T14:00:00Z");
const later = (hours: number) => new Date(SATURDAY.getTime() + hours * 3_600_000);

const tick = (grams: number, more: Partial<Tick> = {}): Tick => ({
  id: crypto.randomUUID(), at: SATURDAY, grams, isAssumed: false, afterScan: 0, ...more,
});
const assumed = (grams: number, more: Partial<Tick> = {}) => tick(grams, { isAssumed: true, ...more });
const scans = (...packages: number[]): Scan[] =>
  packages.map((grams, i) => ({ id: `scan ${i + 1}`, at: later(1), grams, seq: i + 1, isTakenBack: false, fixed: null }));
/** Packages of 500 g, that many hours after the tick. */
const at = (...hours: number[]): Scan[] => hours.map((hour, i) => ({ ...scans(500)[0]!, id: `scan ${i + 1}`, at: later(hour), seq: i + 1 }));
const without = (packages: Scan[], ...taken: number[]) => packages.map((scan) => ({ ...scan, isTakenBack: taken.includes(scan.seq) }));

/** What each tick counts for, and the scans that count by themselves. */
function count(ticks: Tick[], packages: Scan[]) {
  const { ticks: amounts, partOf } = countPurchases(ticks, packages);
  const alone = packages.filter(({ id, isTakenBack }) => !isTakenBack && partOf.get(id)!.size === 0).map(({ grams }) => grams);
  return { ticks: ticks.map(({ id }) => amounts.get(id)), alone };
}

describe("a tick whose amount nobody said", () => {
  test("counts as it is until a package is scanned", () => {
    expect(count([assumed(300)], [])).toEqual({ ticks: [300], alone: [] });
  });

  test("is replaced by the first package, larger or smaller, and the next ones add up", () => {
    expect(count([assumed(300)], scans(500))).toEqual({ ticks: [500], alone: [] });
    expect(count([assumed(300)], scans(200))).toEqual({ ticks: [200], alone: [] });
    expect(count([assumed(300)], scans(500, 500))).toEqual({ ticks: [1000], alone: [] });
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
    expect(count([tick(1000)], scans(500, 500, 400))).toEqual({ ticks: [1400], alone: [] });
  });

  test("comes first beside one that is assumed, which only goes when there are more packages", () => {
    const both = [assumed(300), tick(700)];
    expect(count(both, scans(500))).toEqual({ ticks: [300, 700], alone: [] });
    expect(count(both, scans(500, 700))).toEqual({ ticks: [500, 700], alone: [] });
    expect(count(both, scans(1000))).toEqual({ ticks: [300, 700], alone: [] });
  });
});

describe("one unpacking is one purchase", () => {
  test("which begins with the first package after the tick", () => {
    expect(count([assumed(500, { afterScan: 1 })], scans(500))).toEqual({ ticks: [500], alone: [500] });
    expect(count([assumed(500, { afterScan: 1 })], scans(500, 700))).toEqual({ ticks: [700], alone: [500] });
  });

  test("for which a tick waits two days", () => {
    expect(count([assumed(300)], at(48))).toEqual({ ticks: [500], alone: [] });
    expect(count([assumed(300)], at(48.01, 48.02))).toEqual({ ticks: [300], alone: [500, 500] });
  });

  test("and which takes three hours at most, from the first package", () => {
    expect(count([assumed(300)], at(47, 48.5, 50))).toEqual({ ticks: [1500], alone: [] });
    expect(count([assumed(300)], at(1, 3, 4.01, 5))).toEqual({ ticks: [1000], alone: [500, 500] });
    expect(count([tick(2000)], at(1, 9))).toEqual({ ticks: [2000], alone: [500] });
  });

  test("also without its first package", () => {
    expect(count([assumed(300)], without(at(1, 3, 4.5), 1))).toEqual({ ticks: [500], alone: [500] });
  });

  test("but not one of which nothing is left, or a package scanned by mistake would use up the tick", () => {
    expect(count([assumed(300)], without(at(1, 9, 10), 1))).toEqual({ ticks: [1000], alone: [] });
    expect(count([assumed(300)], without(at(1, 9), 1, 2))).toEqual({ ticks: [300], alone: [] });
    expect(count([assumed(300)], without(at(1, 49), 1))).toEqual({ ticks: [300], alone: [500] });
  });

  test("and belongs to every tick that waits for it", () => {
    const ticks = [assumed(300), assumed(200, { at: later(2), afterScan: 1 })];
    expect(count(ticks, at(1, 3, 5))).toEqual({ ticks: [500, 1000], alone: [] });
  });
});

test("says what of a package belongs to which tick", () => {
  const [one, two] = [tick(300, { at: later(0.5) }), assumed(200)];
  const { partOf } = countPurchases([two, one], scans(200, 200, 50));
  expect(partOf).toEqual(new Map([
    ["scan 1", new Map([[one.id, 200], [two.id, 0]])], ["scan 2", new Map([[one.id, 100], [two.id, 100]])], ["scan 3", new Map([[one.id, 50], [two.id, 0]])],
  ]));
});

describe("a corrected amount", () => {
  /** What the corrected tick, all others and the packages that count by themselves are afterwards. */
  function correct(ticks: Tick[], packages: Scan[], is: number, { free = [] as string[] } = {}) {
    const { ticks: amounts, partOf } = countPurchases(ticks, packages);
    const [first, ...others] = ticks as [Tick, ...Tick[]];
    const { says, fixed, takenBack } = correctPurchase(first, { was: amounts.get(first.id)!, is }, packages, partOf, new Set(free));
    const after = packages.map((scan) => ({ ...scan, isTakenBack: takenBack.includes(scan.id), fixed: fixed.get(scan.id) ?? null }));
    return { ...count([{ ...first, grams: says, isAssumed: false }, ...others], after), takenBack };
  }
  const alone: Parts = new Map();

  test("of less takes back the packages of this tick, and no others", () => {
    expect(correct([assumed(300)], scans(500, 500), 600)).toEqual({ ticks: [600], alone: [], takenBack: ["scan 1", "scan 2"] });
    const [own, other] = scans(500, 500) as [Scan, Scan];
    expect(correct([tick(500)], [own, { ...other, fixed: alone }], 450, { free: ["scan 2"] })).toEqual({ ticks: [450], alone: [500], takenBack: ["scan 1"] });
  });

  test("of more counts at least what is in the packages that may belong to it", () => {
    const [own, other] = scans(500, 500) as [Scan, Scan];
    const packages = [own, { ...other, fixed: alone }];
    for (const [is, counts] of [[600, 1000], [1000, 1000], [1200, 1200]] as const) {
      expect(correct([tick(500)], packages, is, { free: ["scan 2"] })).toEqual({ ticks: [counts], alone: [], takenBack: [] });
      expect(correct([tick(500)], packages, is)).toEqual({ ticks: [is], alone: [500], takenBack: [] });
    }
  });

  test("leaves the other tick of a shared package what it had", () => {
    expect(correct([tick(300), tick(500, { afterScan: 0, at: later(0.1) })], scans(800), 200)).toEqual({ ticks: [200, 500], alone: [], takenBack: [] });
    expect(correct([assumed(300), assumed(500, { at: later(0.1) })], scans(1600), 100)).toEqual({ ticks: [100, 1000], alone: [], takenBack: [] });
  });
});

describe("a package that is taken back", () => {
  /** What is left without the package of that number. */
  function takeBack(ticks: Tick[], packages: Scan[], seq: number) {
    const before = countPurchases(ticks, packages).partOf;
    const left = without(packages, seq);
    const kept = keepParts(ticks, left, before);
    return left.map((scan) => ({ ...scan, fixed: kept.get(scan.id) ?? scan.fixed }));
  }

  test("makes the tick wait again, but not for what was scanned already, in however many unpackings", () => {
    const one = tick(500);
    const left = takeBack([one], at(1, 6, 11, 16), 1);
    expect(count([one], left)).toEqual({ ticks: [500], alone: [500, 500, 500] });
    const [next] = at(21) as [Scan];
    expect(count([one], [...left, { ...next, id: "next", seq: 5, grams: 700 }])).toEqual({ ticks: [700], alone: [500, 500, 500] });
  });

  test("leaves the rest of its unpacking to be divided anew", () => {
    const ticks = [assumed(300), assumed(200, { at: later(0.1) })];
    expect(count(ticks, scans(500, 1000))).toEqual({ ticks: [300, 1200], alone: [] });
    expect(count(ticks, takeBack(ticks, scans(500, 1000), 1))).toEqual({ ticks: [600, 400], alone: [] });
  });

  test("changes nothing for a tick that has its packages from another unpacking", () => {
    const ticks = [assumed(300), assumed(200, { at: later(5), afterScan: 1 })];
    expect(count(ticks, at(1, 6))).toEqual({ ticks: [500, 500], alone: [] });
    expect(count(ticks, takeBack(ticks, at(1, 6), 1))).toEqual({ ticks: [300, 500], alone: [] });
  });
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
      if ("scanned" in step) packages.push({ id: `${packages.length}`, at: SATURDAY, grams: step.scanned, seq: packages.length + 1, isTakenBack: false, fixed: null });
      else ticks.push(tick("said" in step ? step.said : step.assumed, { isAssumed: "assumed" in step, afterScan: packages.length }));
    }
    const { ticks: amounts, partOf } = countPurchases(ticks, packages);
    expect([...amounts.values()].every((grams) => grams > 0)).toBe(true);
    return sumGrams([...amounts.values(), ...packages.filter(({ id }) => partOf.get(id)!.size === 0).map(({ grams }) => grams)]);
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

  test("never leaves a package behind that a tick has counted, whatever is taken back", () => {
    const random = seeded(89);
    const upTo = (max: number) => Math.floor(random() * (max + 1));
    const counting = (ticks: Tick[], packages: Scan[]) => {
      const { partOf } = countPurchases(ticks, packages);
      return packages.filter(({ id, isTakenBack }) => !isTakenBack && partOf.get(id)!.size > 0).map(({ id }) => id);
    };
    let moved = 0;
    for (let run = 0; run < 3000; run++) {
      let [ticks, packages, hour]: [Tick[], Scan[], number] = [[], [], 0];
      for (let i = 0; i <= upTo(9); i++) {
        // Clocks are set back as well.
        hour += [0.1, 1, 2.5, 4, 30, 50, -1][upTo(6)]!;
        const grams = 1 + upTo(900);
        if (random() < 0.4) ticks.push(tick(grams, { at: later(hour), isAssumed: random() < 0.5, afterScan: packages.length }));
        else packages.push({ id: `${packages.length}`, at: later(hour), grams, seq: packages.length + 1, isTakenBack: false, fixed: null });
      }
      while (packages.some(({ isTakenBack }) => !isTakenBack)) {
        const before = counting(ticks, packages);
        const gone = ticks.length > 0 && random() < 0.3 ? ticks[upTo(ticks.length - 1)]! : null;
        const { partOf } = countPurchases(ticks, packages);
        const taken = gone ? packages.filter(({ id }) => partOf.get(id)!.has(gone.id)) : [packages[upTo(packages.length - 1)]!];
        ticks = ticks.filter((one) => one !== gone);
        packages = packages.map((scan) => (taken.includes(scan) ? { ...scan, isTakenBack: true } : scan));
        const after = counting(ticks, packages);
        const left = before.filter((id) => packages.some((scan) => scan.id === id && !scan.isTakenBack));
        expect(after, JSON.stringify({ ticks, packages })).toEqual(expect.arrayContaining(left));
        moved += after.length - left.length;
      }
    }
    expect(moved, "some that counted by themselves belong to a tick now").toBeGreaterThan(50);
  });
});
