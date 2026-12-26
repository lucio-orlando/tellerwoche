import { linesOf, parseHtml } from "./html";

/** Parts that never contain the recipe. */
const AROUND = new Set(["nav", "footer", "button", "select", "textarea"]);

/** What a page says, for a recipe without structured data. The AI cuts it to its own maximum and says so. */
export function readableText(html: string): string {
  return linesOf(parseHtml(html), { without: AROUND }).join("\n");
}
