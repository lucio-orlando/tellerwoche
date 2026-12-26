import { expect, test } from "vitest";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";

/** Compares a language with German, which defines the texts. */
function problemsOf(translation: object, german: object): string[] {
  const texts = textsOf(translation);
  const reference = textsOf(german);
  return [...new Set([...reference.keys(), ...texts.keys()])].flatMap((key) => {
    const text = texts.get(key);
    const original = reference.get(key);
    if (text === undefined) return [`${key} is missing`];
    if (original === undefined) return [`${key} is unknown`];
    if (text.trim() === "") return [`${key} is empty`];
    return placeholdersOf(text) === placeholdersOf(original) ? [] : [`${key} has other placeholders`];
  });
}

function textsOf(messages: object, path = ""): Map<string, string> {
  return new Map(
    Object.entries(messages).flatMap(([name, value]) =>
      typeof value === "string" ? [[path + name, value] as const] : [...textsOf(value, `${path}${name}.`)],
    ),
  );
}

const placeholdersOf = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort().join();

test.each(LOCALES)("%s has the same texts and placeholders as German", (locale) => {
  expect(problemsOf(messages[locale], messages["de-CH"])).toEqual([]);
});

test("the comparison finds every kind of mistake", () => {
  const german = { title: "Hallo {name}", days: { one: "{count} Tag", other: "{count} Tage" } };
  expect(problemsOf(german, german)).toEqual([]);
  expect(problemsOf({ ...german, title: "Hello" }, german)).toEqual(["title has other placeholders"]);
  expect(problemsOf({ ...german, title: "Hello {nombre}" }, german)).toEqual(["title has other placeholders"]);
  expect(problemsOf({ ...german, title: " " }, german)).toEqual(["title is empty"]);
  expect(problemsOf({ ...german, days: { one: "{count} day" } }, german)).toEqual(["days.other is missing"]);
  expect(problemsOf({ ...german, extra: "?" }, german)).toEqual(["extra is unknown"]);
});

test("German uses ss instead of the sharp s", () => {
  expect(JSON.stringify(messages["de-CH"])).not.toMatch(/[ßẞ]/);
});

test.each(LOCALES)("%s sends people to the group of the list that is on the screen", (locale) => {
  const { refusals, settled } = messages[locale].shopping;
  expect(refusals.list_closed).toMatch(new RegExp(`[«“]${settled}[»”]`));
});
