import { expect, test } from "vitest";
import { formatDays, fill, formatDate, formatNumber, labelled, plural } from "@/i18n/format";
import { LOCALES } from "@/i18n/locale";

test("fills placeholders", () => {
  expect(fill("{name} isst {share} % mit {name}", { name: "Anna", share: 60 })).toBe("Anna isst 60 % mit Anna");
  // Names are typed by people and must not be read as placeholders or patterns.
  expect(fill("{a} {b}", { a: "{b}", b: "$&" })).toBe("{b} $&");
});

test("dates are written as in each language", () => {
  const date = new Date("2026-12-26T12:00:00Z");
  expect(formatDate(date, "de-CH")).toBe("26.12.2026");
  expect(formatDate(date, "en")).toBe("26/12/2026");
  expect(formatDate(date, "es")).toBe("26/12/2026");
  expect(formatDate(date, "fr")).toBe("26/12/2026");
  expect(formatDate(date, "it")).toBe("26/12/2026");
  expect(formatDate(date, "es", { dateStyle: "full" })).toBe("sábado, 26\u00a0de\u00a0diciembre de 2026");
});

test("the number of a day stays beside its month", () => {
  const date = new Date("2027-01-03T12:00:00Z");
  const long = { weekday: "long", day: "numeric", month: "long", year: "numeric" } as const;
  expect(formatDate(date, "de-CH", long)).toBe("Sonntag, 3.\u00a0Januar 2027");
  expect(formatDate(date, "en", long)).toBe("Sunday, 3\u00a0January 2027");
  expect(formatDate(date, "es", long)).toBe("domingo, 3\u00a0de\u00a0enero de 2027");
  expect(formatDate(date, "fr", long)).toBe("dimanche 3\u00a0janvier 2027");
  expect(formatDate(date, "it", long)).toBe("domenica 3\u00a0gennaio 2027");
  expect(formatDate(date, "de-CH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })).toBe("3.\u00a0Jan., 13:00");
  // Nothing else is held together.
  expect(formatDate(date, "de-CH", { month: "short", year: "numeric" })).toBe("Jan. 2027");
  expect(formatDate(date, "en", { dateStyle: "medium", timeStyle: "short" })).toBe("3\u00a0Jan 2027, 13:00");
});

test("French counts the first day of a month as such, and no other", () => {
  const on = (day: string, options: Intl.DateTimeFormatOptions) => formatDate(new Date(`${day}T12:00:00Z`), "fr", options);
  const long = { weekday: "long", day: "numeric", month: "long" } as const;
  expect(on("2027-01-01", long)).toBe("vendredi 1er\u00a0janvier");
  expect(on("2027-01-01", { dateStyle: "medium", timeStyle: "short" })).toBe("1er\u00a0janv. 2027, 13:00");
  expect(on("2027-01-11", long)).toBe("lundi 11\u00a0janvier");
  expect(on("2027-01-21", long)).toBe("jeudi 21\u00a0janvier");
  expect(on("2027-01-01", {})).not.toContain("er");
});

test("days change at midnight in Zurich", () => {
  expect(formatDate(new Date("2026-12-26T22:59:59Z"), "de-CH")).toBe("26.12.2026");
  expect(formatDate(new Date("2026-12-26T23:00:00Z"), "de-CH")).toBe("27.12.2026");
  expect(formatDate(new Date("2026-07-01T22:00:00Z"), "de-CH")).toBe("02.07.2026");
});

test("numbers follow the language", () => {
  expect(formatNumber(1790.5, "de-CH")).toBe("1’790.5");
  expect(formatNumber(1790.5, "en")).toBe("1,790.5");
  expect(formatNumber(11790.5, "es")).toBe("11.790,5");
  expect(formatNumber(11790.5, "fr")).toBe("11\u202f790,5");
  expect(formatNumber(11790.5, "it")).toBe("11.790,5");
});

test("plurals follow the language", () => {
  const forms = { one: "{count} plato", other: "{count} platos" };
  expect(plural(forms, 0, "es")).toBe("0 platos");
  expect(plural(forms, 1, "es")).toBe("1 plato");
  // Spanish has a third form for millions, which our texts do not need.
  expect(plural(forms, 1_000_000, "es")).toBe("1.000.000 platos");
  // French has no plural below two.
  const portions = { one: "{count} portion", other: "{count} portions" };
  expect([0, 1.5, 2].map((count) => plural(portions, count, "fr"))).toEqual(["0 portion", "1,5 portion", "2 portions"]);
  expect(plural({ one: "{count} piatto", other: "{count} piatti" }, 0, "it")).toBe("0 piatti");
  expect(plural({ one: "{count} Teller", other: "{count} Teller" }, 1200, "de-CH")).toBe("1’200 Teller");
});

test("days of a week name the month once, and never the year", () => {
  const noon = (day: string) => new Date(`${day}T12:00:00Z`);
  expect(formatDays(noon("2026-12-21"), noon("2026-12-27"), "de-CH", "long")).toBe("21.–27. Dezember");
  expect(formatDays(noon("2026-12-28"), noon("2027-01-03"), "de-CH", "long")).toBe("28.\u00a0Dezember – 3.\u00a0Januar");
  expect(formatDays(noon("2026-12-28"), noon("2027-01-03"), "es", "short")).toBe("28\u00a0dic – 3\u00a0ene");
  expect(formatDays(noon("2027-02-01"), noon("2027-02-07"), "fr", "long")).toBe("1er–7 février");
  expect(formatDays(noon("2026-12-21"), noon("2026-12-27"), "fr", "long")).toBe("21–27 décembre");
  // Italian would get "01–07".
  expect(formatDays(noon("2027-02-01"), noon("2027-02-07"), "it", "long")).toBe("1–7 febbraio");
  expect(formatDays(noon("2026-12-28"), noon("2027-01-03"), "it", "short")).toBe("28\u00a0dic – 3\u00a0gen");
});

test("a word stands before what it is about, in French with a space before the colon", () => {
  expect(LOCALES.map((locale) => labelled("Reis", "200 g", locale))).toEqual(["Reis: 200 g", "Reis: 200 g", "Reis: 200 g", "Reis\u00a0: 200 g", "Reis: 200 g"]);
});
