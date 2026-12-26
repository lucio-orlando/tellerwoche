import { expect, test } from "vitest";
import type { AtHome } from "@/domain/at-home";
import { byWhatIsMissing, type Candidate, suggest } from "@/domain/suggestions";

const DAY = "2027-01-15";
const ALL: AtHome = { missing: [], unclear: 0, isSure: true, isAnyKnown: true, canBeKnown: true, isMainThere: true, isNearlyAll: true };
const NOT_ENOUGH: AtHome = { ...ALL, missing: ["Lauch"], isNearlyAll: false };
const candidate = (id: string, given: Partial<Candidate> = {}): Candidate => ({
  id, atHome: NOT_ENOUGH, fitsFor: null, before: null, after: null, ...given,
});
const read = (candidates: Candidate[]) =>
  suggest(candidates, DAY).map(({ id, reasons }) => [id, ...reasons.map(({ kind }) => kind)].join(" "));

test("nothing stands out: no suggestions", () => {
  expect(suggest([], DAY)).toEqual([]);
  expect(suggest([candidate("a"), candidate("b", { before: "2026-01-01" })], DAY)).toEqual([]);
});

test("a reason holds what it is about", () => {
  const atHome = { ...ALL, missing: ["Rahm"], isSure: false };
  expect(suggest([candidate("a", { atHome, fitsFor: ["anna"] })], DAY)).toEqual([
    { id: "a", reasons: [{ kind: "atHome", atHome }, { kind: "day", personIds: ["anna"] }] },
  ]);
});

test("two good reasons go before one, and what is at home before what fits the day", () => {
  const fitsFor = ["anna"];
  expect(read([candidate("day", { fitsFor }), candidate("home", { atHome: ALL }), candidate("both", { atHome: { ...ALL, missing: ["Rahm"] }, fitsFor })])).toEqual([
    "both atHome day", "home atHome", "day day",
  ]);
});

test("the less is missing or unclear the better, and what is certain goes before what is likely", () => {
  const home = (id: string, given: Partial<AtHome>) => candidate(id, { atHome: { ...ALL, ...given } });
  expect(read([home("two", { missing: ["a"], unclear: 1 }), home("likely", { isSure: false }), home("sure", {})])).toEqual([
    "sure atHome", "likely atHome", "two atHome",
  ]);
});

test("not cooked for long only decides between equals, and is said as a second reason", () => {
  const long = { before: "2026-12-25" };
  expect(read([candidate("a", { atHome: ALL }), candidate("b", { atHome: ALL, ...long })])).toEqual(["b atHome longAgo", "a atHome"]);
  expect(read([candidate("a", { atHome: ALL }), candidate("b", { atHome: { ...ALL, missing: ["x"] }, ...long })])[0]).toBe("a atHome");
  // Two reasons are enough.
  expect(read([candidate("a", { atHome: ALL, fitsFor: ["anna"], ...long })])).toEqual(["a atHome day"]);
});

test.each([
  ["three weeks ago", { before: "2026-12-25" }, true],
  ["a day less", { before: "2026-12-26" }, false],
  ["never", {}, false],
  ["long ago, but soon again", { before: "2026-11-01", after: "2027-01-20" }, false],
  ["long ago, and again in three weeks", { before: "2026-11-01", after: "2027-02-05" }, true],
])("cooked %s", (_when, dates, expected) => {
  expect(read([candidate("a", { atHome: ALL, ...dates })])).toEqual([expected ? "a atHome longAgo" : "a atHome"]);
});

test.each([
  [{ before: "2027-01-13" }, false],
  [{ before: "2027-01-12" }, true],
  [{ after: "2027-01-15" }, false],
  [{ after: "2027-01-17" }, false],
  [{ after: "2027-01-18" }, true],
])("planned on %j, so it is suggested: %s", (dates, expected) => {
  expect(read([candidate("a", { atHome: ALL, ...dates })])).toHaveLength(expected ? 1 : 0);
});

test("equals stay in the order in which they came, and there are never more than three", () => {
  const some = ["c", "a", "e", "b", "d"].map((id) => candidate(id, { atHome: ALL }));
  expect(suggest(some, DAY).map(({ id }) => id)).toEqual(["c", "a", "e"]);
  expect(suggest(some.toReversed(), DAY).map(({ id }) => id)).toEqual(["d", "b", "e"]);
});

test("recipes are ordered by what is missing, and only those with something at home", () => {
  const home = (id: string, given: Partial<AtHome>) => ({ id, atHome: { ...NOT_ENOUGH, ...given } });
  const some = [
    home("two", { missing: ["a", "b"] }), home("nothing", { missing: [], isAnyKnown: false }), home("one", {}),
    home("unclear", { missing: [], unclear: 1 }), home("no main", { missing: ["a"], isMainThere: false }), home("likely", { missing: [], isSure: false }), home("all", ALL), home("one more", {}),
  ];
  expect(byWhatIsMissing(some).map(({ id }) => id)).toEqual(["all", "likely", "unclear", "one", "one more", "two", "no main"]);
});
