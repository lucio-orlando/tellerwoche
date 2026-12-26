import { expect, test } from "vitest";
import { formatDays, fill, formatDate, formatNumber, plural } from "@/i18n/format";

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
  expect(formatDate(date, "es", { dateStyle: "full" })).toBe("sábado, 26 de diciembre de 2026");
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
});

test("plurals follow the language", () => {
  const forms = { one: "{count} plato", other: "{count} platos" };
  expect(plural(forms, 0, "es")).toBe("0 platos");
  expect(plural(forms, 1, "es")).toBe("1 plato");
  // Spanish has a third form for millions, which our texts do not need.
  expect(plural(forms, 1_000_000, "es")).toBe("1.000.000 platos");
  expect(plural({ one: "{count} Teller", other: "{count} Teller" }, 1200, "de-CH")).toBe("1’200 Teller");
});

test("days of a week name the month once, and never the year", () => {
  const noon = (day: string) => new Date(`${day}T12:00:00Z`);
  expect(formatDays(noon("2026-12-21"), noon("2026-12-27"), "de-CH", "long")).toBe("21.–27. Dezember");
  expect(formatDays(noon("2026-12-28"), noon("2027-01-03"), "de-CH", "long")).toBe("28. Dezember – 3. Januar");
  expect(formatDays(noon("2026-12-28"), noon("2027-01-03"), "es", "short")).toBe("28 dic – 3 ene");
});
