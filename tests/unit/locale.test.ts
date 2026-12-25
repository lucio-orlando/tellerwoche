import { expect, test } from "vitest";
import { chooseLocale } from "@/i18n/locale";

test("the stored language comes first, then the cookie, then the browser, then German", () => {
  const all = { stored: "es", cookie: "en", acceptLanguage: "de" };
  expect(chooseLocale(all)).toBe("es");
  expect(chooseLocale({ ...all, stored: null })).toBe("en");
  expect(chooseLocale({ acceptLanguage: "es" })).toBe("es");
  expect(chooseLocale({})).toBe("de-CH");
});

test("unknown values are ignored", () => {
  expect(chooseLocale({ stored: "fr", cookie: "<script>", acceptLanguage: "en" })).toBe("en");
  expect(chooseLocale({ stored: "", cookie: "EN", acceptLanguage: "" })).toBe("de-CH");
});

test.each([
  ["de-DE,de;q=0.9,en;q=0.8", "de-CH"],
  ["en-US,en;q=0.9", "en"],
  ["es-419", "es"],
  ["EN-gb", "en"],
  ["fr-CH, fr;q=0.9, es;q=0.5, en;q=0.7", "en"],
  ["en;q=0, es", "es"],
  ["en;q=0.2,es;q=0.2", "en"],
  ["fr,*;q=0.5", "de-CH"],
  ["english, ;;q=, es;q=high", "de-CH"],
])("a browser asking for %s gets %s", (acceptLanguage, locale) => {
  expect(chooseLocale({ acceptLanguage })).toBe(locale);
});
