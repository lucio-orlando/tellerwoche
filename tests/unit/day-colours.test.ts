import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { GROUND } from "@/theme-colors";
import { dayProps } from "@/ui/day";

const css = readFileSync("src/app/globals.css", "utf8");

/** The custom properties of the first rule with this selector. */
function rule(selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`No rule for ${selector}`);
  const body = css.slice(start, css.indexOf("}", start));
  return new Map([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name!, value!]));
}

/** The colour that a property has in one of the two modes, also if it stands for another one. */
function colour(of: Map<string, string>, name: string, mode: "light" | "dark"): string {
  const value = of.get(name) ?? "";
  const pair = value.match(/^light-dark\((.+), (.+)\)$/);
  const one = pair ? pair[mode === "light" ? 1 : 2]! : value;
  const other = one.match(/^var\(--([\w-]+)\)$/)?.[1];
  if (other) return colour(of, other, mode);
  if (!/^#[\da-f]{6}$/.test(one)) throw new Error(`--${name} has no colour in the ${mode}: ${one}`);
  return one;
}

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

function contrast(one: string, other: string): number {
  const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (light! + 0.05) / (dark! + 0.05);
}

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

test("the contrast is that of the standard", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
  expect(contrast("#767676", "#ffffff")).toBeCloseTo(4.54);
});

describe.each(["light", "dark"] as const)("in the %s", (mode) => {
  const root = rule(":root");
  const neutral = (name: string) => colour(root, name, mode);

  test.each(WEEKDAYS)("%s can be read, also as today", (weekday) => {
    const day = rule(`[data-day="${WEEKDAYS.indexOf(weekday)}"]`);
    expect(contrast(colour(day, "day", mode), colour(day, "on-day", mode))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colour(day, "bright", mode), colour(day, "on-bright", mode))).toBeGreaterThanOrEqual(4.5);
  });

  test.each(["ground", "quiet"])("words and edges can be seen on %s", (surface) => {
    for (const text of ["ink", "muted", "danger"]) {
      expect(contrast(neutral(text), neutral(surface)), text).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(neutral("outline"), neutral(surface))).toBeGreaterThanOrEqual(3);
  });

  test("the button that deletes can be read", () => {
    expect(contrast(neutral("danger"), neutral("on-danger"))).toBeGreaterThanOrEqual(4.5);
  });

  test("the bar of the browser gets the colour of the page", () => {
    expect(GROUND[mode]).toBe(neutral("ground"));
  });
});

test("today is bright in both modes", () => {
  const today = rule("[data-today]");
  expect([today.get("day"), today.get("on-day")]).toEqual(["var(--bright)", "var(--on-bright)"]);
  // Of two rules that weigh the same, the later one counts.
  expect(css.indexOf("[data-today] {")).toBeGreaterThan(css.indexOf('[data-day="6"] {'));
});

test.each(["src/app/icon.svg", "scripts/icons/plate.svg"])("the ring in %s has the bright colours of the week, Monday first", (file) => {
  const ring = [...readFileSync(file, "utf8").matchAll(/ stroke="(#[\da-f]{6})"/g)].map(([, one]) => one);
  expect(ring).toEqual(WEEKDAYS.map((_, day) => rule(`[data-day="${day}"]`).get("bright")));
});

test("a day has the number of its weekday, Monday first, and today says so", () => {
  expect(dayProps("2026-12-28")).toEqual({ "data-day": 0 });
  expect(dayProps("2027-01-03", "2027-01-03")).toEqual({ "data-day": 6, "data-today": true });
  expect(dayProps("2027-01-03", "2027-01-02")).toEqual({ "data-day": 6 });
});
