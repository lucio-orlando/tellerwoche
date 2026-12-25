import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readableText } from "@/server/import/readable-text";

test("gives the words of a page, one block per line", () => {
  const html = readFileSync("tests/fixtures/pages/no-recipe.html", "utf8");
  expect(readableText(html).split("\n")).toEqual([
    "Über uns",
    "Rüeblisuppe",
    "Für 4 Personen, schnell gemacht.",
    "500 g Rüebli",
    "1 Zwiebel",
    "1 EL Öl",
    "Zeit 30 Minuten",
    "Hitze < 80 °C &amp; rühren",
  ]);
});

test("leaves out characters that nobody sees", () => {
  expect(readableText("a\u0000b\u200bc\u202ed\u00ad &#7; e")).toBe("abcd e");
});

test("ends after 40,000 characters, without half a character", () => {
  expect(readableText(`<p>${"a".repeat(50_000)}`)).toHaveLength(40_000);
  const text = readableText(`<p>${"a".repeat(39_999)}🍅🍅`);
  expect(text).toHaveLength(39_999);
});

test("copes with an empty page", () => expect(readableText("")).toBe(""));

test("gives what it has read of a page with too many elements", () => {
  expect(readableText(`<h1>Rüeblisuppe</h1>${"<p>x".repeat(300_000)}`)).toMatch(/^Rüeblisuppe\nx\n/);
});

describe("pages made to keep the server busy", () => {
  const repeat = (length: number, part: (index: number) => string) => Array.from({ length }, (_, index) => part(index)).join("");
  test.each([
    ["deeply nested elements", () => `${"<div>".repeat(400_000)}text`],
    ["deeply nested elements that are never found", () => `${"<a-b>".repeat(60_000)}${"</c-d>".repeat(300_000)}The end`],
    ["formatting that every paragraph repeats", () => `<p>${repeat(50_000, (i) => `<font size=${i}>`)}` + "<p>x".repeat(200_000)],
    ["a tag with countless attributes", () => `<p ${repeat(350_000, (i) => `a${i} `)}>text`],
    ["a tag with countless attributes that never ends", () => `<p ${repeat(350_000, (i) => `a${i} `)}`],
    ["text that a table pushes out", () => `<table>${"<tr>x<b>y".repeat(200_000)}`],
    ["countless comments", () => "x<!---->".repeat(300_000)],
    ["blank space", () => " \n".repeat(1_500_000)],
    ["open brackets", () => "<".repeat(3_000_000)],
  ])("%s", (_name, build) => {
    const html = build();
    const start = performance.now();
    const text = readableText(html);
    // Generous, for slow machines. With quadratic time, this would take minutes.
    expect(performance.now() - start).toBeLessThan(15_000);
    expect(text.length).toBeLessThanOrEqual(40_000);
    if (html.endsWith("The end")) expect(text).toBe("The end");
  }, 60_000);
});
