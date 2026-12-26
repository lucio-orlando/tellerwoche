import { decodeHtml } from "@/server/import/decode-html";
import { readJsonLd } from "@/server/import/json-ld";
import { FetchFailedError, type safeFetch, UnsafeUrlError } from "@/server/import/safe-fetch";

const HEAD = ["Result", "Servings", "Lines", "Steps", "Picture", "Title", "Link"];
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_TITLE = 40;

/** What an import would find behind each link, one after the other. Nothing is saved, and no AI is asked. */
export async function linkTable(links: string[], fetch: typeof safeFetch): Promise<string> {
  const rows = [HEAD];
  for (const link of links) rows.push([...(await look(link, fetch)), link]);
  const widths = HEAD.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()).join("\n");
}

async function look(link: string, fetch: typeof safeFetch): Promise<string[]> {
  const nothing = (result: string) => [result, "-", "-", "-", "-", "-"];
  try {
    const { body, contentType, finalUrl } = await fetch(link, { maxBytes: MAX_BYTES, accept: "html" });
    const found = readJsonLd(decodeHtml(body, contentType), finalUrl);
    if (!found) return nothing("needs AI");
    const { title, servings, servingsText, ingredientLines, steps, imageUrl } = found;
    return [
      "recipe",
      servings?.toString() ?? `? (${servingsText ?? "none"})`,
      String(ingredientLines.length),
      String(steps.length),
      imageUrl ? "yes" : "no",
      title.slice(0, MAX_TITLE),
    ];
  } catch (error) {
    if (error instanceof UnsafeUrlError) return nothing("unsafe");
    if (error instanceof FetchFailedError) return nothing(error.reason);
    throw error;
  }
}
