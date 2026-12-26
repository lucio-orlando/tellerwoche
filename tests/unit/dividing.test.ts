import { expect, test } from "vitest";
import {
  cookInstead, divideLeftover, giveShare, inviteGuests, leaveTable, mostFor, roundPortion, servingsOf, sitDown, stepPortion,
} from "@/domain/dividing";
import { validateShares, WHOLE } from "@/domain/portions";
import { seeded } from "./seeded";

const split = (shares: Record<string, number>, leftoverShare = 0, guestShare = 0) => ({ shares, guestShare, leftoverShare });

test("a larger portion comes out of what is left over first", () => {
  expect(giveShare(split({ anna: 2500, beat: 2500 }, 5000), "anna", 4000)).toEqual(split({ anna: 4000, beat: 2500 }, 3500));
});

test("if nothing is left over, the others give some in proportion", () => {
  expect(giveShare(split({ anna: 4000, beat: 4000, mia: 2000 }), "anna", 5500)).toEqual(split({ anna: 5500, beat: 3000, mia: 1500 }));
  expect(giveShare(split({ anna: 2000, beat: 6000 }, 0, 2000), "anna", 4000)).toEqual(split({ anna: 4000, beat: 4500 }, 0, 1500));
});

test("a smaller portion is left over and nobody else gets more", () => {
  expect(giveShare(split({ anna: 5000, beat: 5000 }), "beat", 3000)).toEqual(split({ anna: 5000, beat: 3000 }, 2000));
});

test("what is planned as leftovers already is not given away", () => {
  expect(giveShare(split({ anna: 2500, beat: 2500 }, 5000), "anna", 5000, 4000)).toEqual(split({ anna: 5000, beat: 1000 }, 4000));
  expect(giveShare(split({ anna: 6000 }, 4000), "anna", 9000, 4000)).toEqual(split({ anna: 6000 }, 4000));
});

test("everybody else keeps something to eat", () => {
  // Four servings, so a quarter of one is 625.
  expect(mostFor(split({ anna: 2500, beat: 7500 }), "anna", 4)).toBe(9375);
  expect(mostFor(split({ anna: 2500, beat: 2500 }, 5000), "anna", 4, 3000)).toBe(6375);
  expect(mostFor(split({ anna: 10_000 }), "anna", 4)).toBe(10_000);
  // Somebody who has less than that already is no reason to have less oneself.
  expect(mostFor(split({ anna: 9900, beat: 100 }), "anna", 4)).toBe(9900);
});

test("somebody who sits down gets a serving, and somebody who leaves leaves it over", () => {
  expect(sitDown(split({ anna: 2500 }, 7500), "beat", 4)).toEqual(split({ anna: 2500, beat: 2500 }, 5000));
  // Where nothing is left for them, the others move closer together.
  expect(sitDown(split({ anna: 5000, beat: 5000 }), "mia", 2)).toEqual(split({ anna: 3334, beat: 3333, mia: 3333 }));
  expect(sitDown(split({ anna: 10_000 }), "beat", 1)).toEqual(split({ anna: 5000, beat: 5000 }));
  expect(leaveTable(split({ anna: 5000, beat: 5000 }), "beat")).toEqual(split({ anna: 5000 }, 5000));
  expect(sitDown(split({}, 10_000), "anna", 1)).toEqual(split({ anna: 10_000 }));
});

test("every further guest gets as much as the others, and the first one a serving", () => {
  expect(inviteGuests(split({ anna: 2500 }, 7500), { from: 0, to: 2 }, 4)).toEqual(split({ anna: 2500 }, 2500, 5000));
  expect(inviteGuests(split({ anna: 2500 }, 5000, 2500), { from: 2, to: 3 }, 4)).toEqual(split({ anna: 2500 }, 3750, 3750));
  expect(inviteGuests(split({ anna: 2500 }, 2500, 5000), { from: 2, to: 0 }, 4)).toEqual(split({ anna: 2500 }, 7500, 0));
});

test("cooking more keeps the portions and leaves more over", () => {
  expect(cookInstead(split({ anna: 6000, beat: 4000 }), { from: 2, to: 4 })).toEqual(split({ anna: 3000, beat: 2000 }, 5000));
});

test("cooking less takes from what is left over first, and then from everybody", () => {
  expect(cookInstead(split({ anna: 3000, beat: 2000 }, 5000), { from: 4, to: 3 })).toEqual(split({ anna: 4000, beat: 2667 }, 3333));
  expect(cookInstead(split({ anna: 6000, beat: 4000 }), { from: 2, to: 1 })).toEqual(split({ anna: 6000, beat: 4000 }));
  expect(cookInstead(split({ anna: 3000, beat: 2000 }, 5000), { from: 4, to: 2 }, 4000)).toEqual(split({ anna: 3600, beat: 2400 }, 4000));
});

test("a leftover is divided like the dish was, as far as it goes", () => {
  expect(divideLeftover({ anna: 3000, beat: 2000 }, 5000)).toEqual({ anna: 3000, beat: 2000 });
  expect(divideLeftover({ anna: 3000, beat: 2000 }, 2500)).toEqual({ anna: 1500, beat: 1000 });
  expect(divideLeftover({ anna: 3000 }, 6000)).toEqual({ anna: 3000 });
  // So little that not everybody gets a share of it.
  expect(divideLeftover({ anna: 3000, beat: 2000 }, 1)).toEqual({ anna: 1 });
});

test("portions are counted in servings and move by quarters", () => {
  expect(servingsOf(2500, 4)).toBe(1);
  expect(stepPortion(2500, 4, 1)).toBe(3125);
  expect(stepPortion(2500, 4, -1)).toBe(1875);
  // From an odd portion to the next quarter in that direction.
  expect(stepPortion(2700, 4, 1)).toBe(3125);
  expect(stepPortion(2700, 4, -1)).toBe(2500);
  // Rounding must not make a step that does nothing.
  expect(servingsOf(stepPortion(3333, 3, 1), 3)).toBeCloseTo(1.25, 3);
  expect(roundPortion(0.9999)).toBe(1);
  expect(roundPortion(1.2501)).toBe(1.25);
  expect(roundPortion(1.13)).toBe(1.1);
  expect(roundPortion(0.02)).toBe(0.1);
  expect(roundPortion(0)).toBe(0);
});

test("whatever people do one after the other, the dish stays whole and planned leftovers stay", () => {
  const random = seeded(13);
  const upTo = (max: number) => Math.floor(random() * (max + 1));
  for (let round = 0; round < 300; round++) {
    const reserved = upTo(3000);
    let cooked = 1 + upTo(7);
    let guests = 0;
    let now = split({ a: 0, b: 0 }, WHOLE);
    for (let step = 0; step < 12; step++) {
      const who = "abcd"[upTo(3)]!;
      const action = upTo(3);
      if (action === 0) now = who in now.shares ? leaveTable(now, who) : sitDown(now, who, cooked, reserved);
      else if (action === 1 && who in now.shares) now = giveShare(now, who, upTo(WHOLE), reserved);
      else if (action === 2) {
        const to = upTo(4);
        now = inviteGuests(now, { from: guests, to }, cooked, reserved);
        guests = to;
      } else {
        const to = 1 + upTo(7);
        now = cookInstead(now, { from: cooked, to }, reserved);
        cooked = to;
      }
      expect(validateShares({ ...now, shares: Object.values(now.shares) })).toBe(true);
      expect(now.leftoverShare).toBeGreaterThanOrEqual(reserved);
      if (guests === 0) expect(now.guestShare).toBe(0);
    }
  }
});
