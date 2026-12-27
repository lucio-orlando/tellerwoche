import { describe, expect, test } from "vitest";
import { announce, detailsOf, titleOf, troubleOf } from "@/app/(app)/scannen/scan-texts";
import type { Missing, ScanEntry } from "@/app/(app)/scannen/scan-store";
import { messages } from "@/messages";
import type { PantryDetails } from "@/server/pantry";
import type { ListEffect } from "@/server/purchases";

const i18n = { locale: "de-CH" as const, t: messages["de-CH"] };
const CODE = "7610000000017";

const packageOf = (list: ListEffect = "none", failure: ScanEntry["packages"][number]["failure"] = null) => ({
  opId: "1", isBooked: true, list, doing: null, failure, isUnsure: false, isUnwanted: false,
});
const entryOf = (more: Partial<ScanEntry> = {}): ScanEntry => ({
  id: "1", at: 0, code: CODE, missing: null, booked: null, wasOnList: false, isOnList: false, packages: [packageOf()], askAgain: null, hasAskedByItself: false, ...more,
});
const bookedOf = (list: ListEffect, more: Partial<ScanEntry> = {}, grams: number | null = 500, food = "Reis") =>
  entryOf({
    booked: { result: "booked", scanId: "1", list, grams, product: { id: "p", name: "Basmati" }, food: { id: "f", name: food } },
    packages: [packageOf(list)], ...more,
  });
const stock = { id: "f", tracking: "amount", grams: 1500, state: null, isDoubtful: false, gramsPerPiece: null } as unknown as PantryDetails;
const open = (missing: Missing, askAgain: ScanEntry["askAgain"] = null) => entryOf({ missing, askAgain, packages: [{ ...packageOf(), isBooked: false }] });
const spoken = (entry: ScanEntry) => announce(entry, stock, i18n);

describe("a booked package", () => {
  test("says its name, its weight and what happened to the list", () => {
    expect(spoken(bookedOf("ticked"))).toBe("Basmati, 500 g, von der Liste abgehakt");
    expect(spoken(bookedOf("counted"))).toBe("Basmati, 500 g, gehört zu deinem Einkauf");
    expect(spoken(bookedOf("none"))).toBe("Basmati, 500 g, im Vorrat: 1.5 kg");
  });

  test("that did not change the stock says so, with what is there", () => {
    expect(detailsOf(bookedOf("included"), stock, i18n).effect).toBe("war schon mitgezählt, im Vorrat: 1.5 kg");
    expect(detailsOf(bookedOf("included"), undefined, i18n).effect).toBe("war schon mitgezählt");
  });

  test("of a food that is only there or not needs no amount", () => {
    const simple = { ...stock, tracking: "simple", state: "have" } as unknown as PantryDetails;
    expect(announce(bookedOf("none", {}, null), simple, i18n)).toBe("Basmati, im Vorrat");
  });

  test("counts, also without a weight, and names its food only if that is another name", () => {
    const three = { packages: [packageOf(), packageOf(), packageOf()] };
    expect(detailsOf(bookedOf("none", three), stock, i18n)).toMatchObject({ amount: "3 × 500 g", food: "Reis" });
    expect(detailsOf(bookedOf("none", three, null), stock, i18n).amount).toBe("3 Packungen");
    expect(detailsOf(bookedOf("none", {}, null, "Basmati"), stock, i18n)).toMatchObject({ amount: null, food: null });
  });

  test("that was taken back says whether the list is open again", () => {
    expect(spoken(bookedOf("none", { packages: [] }))).toBe("Basmati, rückgängig gemacht");
    expect(spoken(bookedOf("none", { packages: [], wasOnList: true, isOnList: true }))).toBe("Basmati, rückgängig gemacht, auf der Liste wieder offen");
    // Somebody has ticked it by hand since.
    expect(spoken(bookedOf("none", { packages: [], wasOnList: true }))).toBe("Basmati, rückgängig gemacht");
    // It has come onto the list only after the scan.
    expect(spoken(bookedOf("none", { packages: [], isOnList: true }))).toBe("Basmati, rückgängig gemacht");
  });
});

test("every question has a sentence of its own", () => {
  const product = { id: "p", name: "Basmati" };
  const reached = (reason: "limit" | "service", retryAfterSec: number): Missing => ({ result: "not_reached", code: CODE, reason, retryAfterSec });
  const entries = [
    open({ result: "needs_food", code: CODE, name: "Bio Hafer", grams: null, per100g: {}, extras: { fibre: null, saturatedFat: null }, suggestion: null }),
    open({ result: "needs_weight", code: CODE, product, food: { id: "f", name: "Reis" } }),
    open({ result: "unknown", code: CODE }),
    open(reached("service", 10), { at: 1, isByItself: false }),
    open(reached("limit", 40), { at: 1, isByItself: true }),
    open(reached("limit", 50_400)),
    entryOf({ code: null, packages: [] }),
  ];
  const texts = entries.map((entry) => troubleOf(entry, i18n));
  expect(new Set(texts).size).toBe(entries.length);
  expect(texts.at(-1)).toBe("Das ist eine Etikette aus dem Laden. Trag die Menge im Vorrat ein.");
  expect(entries.map((entry) => titleOf(entry, i18n.t))).toEqual([
    "Bio Hafer", "Basmati", "Neues Produkt", "Neues Produkt", "Neues Produkt", "Neues Produkt", "Etikette von der Waage im Laden",
  ]);
  // Nobody should wait for hours, or count seconds.
  expect(texts.join()).not.toMatch(/\d/);
});

test("a failure says what is not sure, and of which package", () => {
  const failed = (during: "booking" | "takingBack", error: "unconfirmed" | "conflict" | "signedOut") => packageOf("none", { during, error });
  const first = troubleOf(entryOf({ packages: [{ ...failed("booking", "unconfirmed"), isBooked: false }] }), i18n);
  const more = troubleOf(bookedOf("none", { packages: [packageOf(), { ...failed("booking", "unconfirmed"), isBooked: false }] }), i18n);
  const back = troubleOf(bookedOf("none", { packages: [failed("takingBack", "unconfirmed")] }), i18n);
  const never = troubleOf(bookedOf("none", { packages: [failed("takingBack", "conflict")] }), i18n);
  const signedOut = troubleOf(bookedOf("none", { packages: [failed("takingBack", "signedOut")] }), i18n);
  expect(new Set([first, more, back, never, signedOut]).size).toBe(5);
  expect(titleOf(entryOf(), i18n.t)).toBe(CODE);
});

test("a package that is being taken back does not look as if it were still there", () => {
  const entry = bookedOf("ticked", { packages: [{ ...packageOf("ticked"), doing: "takingBack" }] });
  expect(detailsOf(entry, stock, i18n)).toEqual({ amount: null, food: null, effect: "wird rückgängig gemacht …" });
  expect(spoken(entry)).toBe("Basmati, wird rückgängig gemacht …");
  expect(detailsOf(bookedOf("ticked", { packages: [] }), stock, i18n)).toMatchObject({ amount: null, food: null });
});
