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

test("French has the spaces of its punctuation, and they never end a line", () => {
  const texts = [...textsOf(messages.fr)].filter(([, text]) => /\S[:;?!»]| [:;?!»]|«\S|« /u.test(text.replace(/https?:/g, "")));
  expect(texts).toEqual([]);
});

// "31 of 130" at the end of a line and a lonely "g" on the next one is hard to read in the narrow columns of the week.
test.each(LOCALES)("%s never parts a number from its gram", (locale) => {
  expect([...textsOf(messages[locale])].filter(([, text]) => /\} g(?!\p{L})/u.test(text))).toEqual([]);
});

// Whoever controls the app by voice says the word that they see.
test.each(LOCALES)("%s has the visible word of a button in its spoken name", (locale) => {
  const { cooking, devices, review, shopping, stock } = messages[locale];
  const buttons = [[review.change, shopping.changeLastDay], [cooking.title, cooking.of], [stock.undo, stock.undoOf], [devices.end, devices.endOf]] as const;
  for (const [seen, spoken] of buttons) expect(spoken.toLowerCase()).toContain(seen.toLowerCase());
});

test.each([
  ["de-CH", /zurück(zu)?nehm|zurückgenommen|nimmst du \S+ zurück/i],
  ["en", /\b(take|taken|took|taking) (it |this |that )?back\b/i],
  ["es", /revertir|anular/i],
  ["fr", /défaire|revenir en arrière/i],
  ["it", /disfa|ripristina la modifica/i],
] as const)("%s has one word for undoing, on every button and in every sentence", (locale, others) => {
  const { scan, stock, weight, takeOver } = messages[locale];
  expect(new Set([scan.takeBack, stock.undo, weight.undo, takeOver.undo]).size).toBe(1);
  expect([...textsOf(messages[locale])].filter(([, text]) => others.test(text))).toEqual([]);
});

test.each(LOCALES)("%s sends people to the group of the list that is on the screen", (locale) => {
  const { refusals, settled } = messages[locale].shopping;
  expect(refusals.list_closed).toMatch(new RegExp(`[«“]\\s?${settled}\\s?[»”]`));
});

test.each([
  ["de-CH", /Wer die App betreibt oder \S+ Login zurücksetzt, könnte /],
  ["en", /whoever runs the app or resets \S+ account could /],
  ["es", /quien administra la app o restablece \S+ cuenta podría /],
  ["fr", /la personne qui gère l’app ou réinitialise \S+ compte pourrait /],
  ["it", /chi gestisce l’app o reimposta (il tuo |l’)account potrebbe /],
] as const)("whoever hides their goals learns who could see them all the same, at the first choice as well (%s)", (locale, words) => {
  const { goals, welcome } = messages[locale];
  expect(goals.notSecret).toMatch(words);
  expect(welcome.noHint).toMatch(words);
});
