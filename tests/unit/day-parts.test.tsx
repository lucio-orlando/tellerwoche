import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { I18nProvider } from "@/i18n/client";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/messages";
import { DayTag } from "@/ui/day-tag";
import { DishPlate } from "@/ui/dish-plate";
import { Meter } from "@/ui/meter";

const MONDAY = "2026-12-21";

const render = (part: ReactNode, locale: Locale = "de-CH") =>
  renderToStaticMarkup(
    <I18nProvider locale={locale} t={messages[locale]}>
      {part}
    </I18nProvider>,
  );

const seen = (html: string) => html.match(/aria-hidden="true"[^>]*>([^<]*)</)?.[1];
const heard = (html: string) => html.match(/class="sr-only"[^>]*>([^<]*)</)?.[1];

test("a day tag shows the short day in its colour, and says the whole one", () => {
  const tag = render(<DayTag date={MONDAY} today="2026-12-24" />);
  expect([seen(tag), heard(tag)]).toEqual(["Mo", "Montag"]);
  expect(tag).toContain('data-day="0"');
  expect(tag).not.toContain("data-today");
  expect(render(<DayTag date={MONDAY} today={MONDAY} />)).toContain("data-today");
});

test("a day tag carries the date where a weekday is there twice", () => {
  const tag = render(<DayTag date={MONDAY} today="2026-12-24" withDate />);
  expect([seen(tag), heard(tag)]).toEqual(["Mo 21", "Montag, 21.\u00a0Dezember"]);
});

test("a day tag begins with a capital letter in every language", () => {
  expect(seen(render(<DayTag date={MONDAY} today={MONDAY} />, "es"))).toBe("Lun");
  expect(seen(render(<DayTag date={MONDAY} today={MONDAY} />, "en"))).toBe("Mon");
});

test("a plate shows the picture of the dish, and the small one where that is enough", () => {
  expect(render(<DishPlate imageId="abc" title="Rösti" />)).toContain('src="/bilder/abc"');
  expect(render(<DishPlate imageId="abc" title="Rösti" isSmall />)).toContain('src="/bilder/abc/klein"');
});

test.each([["Älplermagronen", "Ä"], ["ñoquis", "Ñ"], [" 3-Käse-Auflauf", "3"], ["«Omas» Rösti", "O"], ["👩‍🍳 Suppe", "S"]])(
  "without a picture, the plate of %s has the letter %s",
  (title, letter) => {
    const plate = render(<DishPlate imageId={null} title={title} />);
    expect(seen(plate)).toBe(letter);
    expect(plate).not.toContain("<img");
  },
);

test.each([[0, "0%"], [0.25, "25%"], [1, "100%"], [1.7, "100%"], [-0.1, "0%"], [NaN, "0%"], [Infinity, "100%"]])("a share of %s fills %s of a meter", (share, width) => {
  const meter = render(<Meter share={share} />);
  expect([...meter.matchAll(/ width="([^"]*)"/g)].map(([, found]) => found)).toEqual(["100%", width]);
  expect(meter).not.toContain("style=");
});
