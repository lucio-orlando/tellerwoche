import { cut, linesOf, parseHtml } from "./html";

const MAX_CHARACTERS = 40_000;
/** Parts that never contain the recipe. */
const AROUND = new Set(["nav", "footer", "button", "select", "textarea"]);

/** What a page says, for a recipe without structured data. Goes to the AI, so it has a fixed maximum. */
export function readableText(html: string): string {
  return cut(linesOf(parseHtml(html), { without: AROUND }).join("\n"), MAX_CHARACTERS);
}
