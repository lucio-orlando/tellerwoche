import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { IngredientList } from "@/app/(cooking)/ingredients";
import type { DishLine } from "@/app/(cooking)/load-dish";
import { I18nProvider } from "@/i18n/client";
import { messages } from "@/messages";

const LINE = { id: "1", food: null, pieces: { one: null, many: null }, saysMore: false, hasAmount: true };

/** The amount as it is written, with the language it is in. */
function amountOf(line: DishLine) {
  const dish = { recipeId: "1", title: "Suppe", servings: 4, lines: [line], steps: [] };
  const html = renderToStaticMarkup(
    <I18nProvider locale="es" t={messages.es}>
      <IngredientList dish={dish} pot={{ servings: 4, ticked: new Set(), onTick: () => {} }} />
    </I18nProvider>,
  );
  const [, attributes, amount] = html.match(/<strong([^>]*)>([^<]*)</)!;
  return { amount, lang: attributes!.match(/ lang="([^"]*)"/)?.[1] };
}

test("an amount in the words of the recipe is in its language, and one that the app writes is in its language", () => {
  expect(amountOf({ ...LINE, text: "2 Handvoll Kräuter", lang: "de", amount: null, isAsWritten: false })).toEqual({ amount: "2 Handvoll", lang: "de" });
  const spoons = { quantity: { min: 2, max: 2 }, unit: "el" as const, grams: null };
  expect(amountOf({ ...LINE, text: "etwas Öl", lang: "de", food: "Öl", foodLang: "de", amount: spoons, isAsWritten: false })).toEqual({ amount: "2 cucharadas", lang: undefined });
});
