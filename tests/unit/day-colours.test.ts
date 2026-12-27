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

/** What stands between the brackets of a function, of which each may be another function. */
function argumentsOf(value: string): string[] {
  const found = [""];
  let depth = 0;
  for (const letter of value.slice(value.indexOf("(") + 1, -1)) {
    if (letter === "(") depth++;
    if (letter === ")") depth--;
    if (letter === "," && depth === 0) found.push("");
    else found[found.length - 1] += letter;
  }
  return found.map((one) => one.trim());
}

/** The colour that a property has in one of the two modes, also if it stands for another one or is mixed of two. */
function colour(of: Map<string, string>, name: string, mode: "light" | "dark"): string {
  const resolve = (value: string): string => {
    if (value.startsWith("light-dark(")) return resolve(argumentsOf(value)[mode === "light" ? 0 : 1]!);
    if (value.startsWith("var(")) {
      const [other, instead] = argumentsOf(value);
      return instead && !of.has(other!.slice(2)) ? resolve(instead) : colour(of, other!.slice(2), mode);
    }
    if (value.startsWith("color-mix(in srgb,")) {
      const [, first, second] = argumentsOf(value);
      const [, one, percent] = first!.match(/^(.+) (\d+)%$/)!;
      return mix(resolve(one!), Number(percent) / 100, resolve(second!));
    }
    if (!/^#[\da-f]{6}$/.test(value)) throw new Error(`--${name} has no colour in the ${mode}: ${value}`);
    return value;
  };
  return resolve(of.get(name) ?? "");
}

function mix(one: string, share: number, other: string): string {
  const parts = [1, 3, 5].map((at) => {
    const [a, b] = [one, other].map((hex) => parseInt(hex.slice(at, at + 2), 16));
    return Math.round(a! * share + b! * (1 - share)).toString(16).padStart(2, "0");
  });
  return `#${parts.join("")}`;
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

/** Those of `ShareBar` on its lighter parts. */
const DARK_LETTERS = "#17151a";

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

  test.each(WEEKDAYS)("a page about a %s can be read, with its darker shades and the parts of a dish", (weekday) => {
    const page = new Map([
      ...[...root].map(([name, value]) => [`page-${name}`, value] as const),
      ...rule(`[data-day="${WEEKDAYS.indexOf(weekday)}"]`),
      ...[...rule("@utility day-page")].filter(([name]) => !name.startsWith("page-")),
    ]);
    const on = (text: string, surface: string) => contrast(colour(page, text, mode), colour(page, surface, mode));
    for (const surface of ["ground", "quiet", "line"]) {
      for (const text of ["ink", "muted"]) expect(on(text, surface), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const surface of ["ground", "quiet"]) {
      expect(on("danger", surface), `danger on ${surface}`).toBeGreaterThanOrEqual(4.5);
      expect(on("outline", surface), `outline on ${surface}`).toBeGreaterThanOrEqual(3);
    }
    expect(on("on-main", "main")).toBeGreaterThanOrEqual(4.5);
    expect(on("main", "ground"), "main on ground").toBeGreaterThanOrEqual(3);
    expect(on("on-share-1", "share-1")).toBeGreaterThanOrEqual(4.5);
    for (const share of ["share-2", "share-3"]) expect(contrast(DARK_LETTERS, colour(page, share, mode)), share).toBeGreaterThanOrEqual(4.5);
  });

  test.each(WEEKDAYS)("the lighter parts of a dish can be read on an ordinary page on a %s", (weekday) => {
    const bright = colour(rule(`[data-day="${WEEKDAYS.indexOf(weekday)}"]`), "bright", mode);
    for (const share of [0.65, 0.4]) expect(contrast(DARK_LETTERS, mix(bright, share, "#ffffff"))).toBeGreaterThanOrEqual(4.5);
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
