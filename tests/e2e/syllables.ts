import type { Locator } from "@playwright/test";

/**
 * How many letters of a word stand alone at the start of a line at least, over all names in `texts` and all breaks in
 * them. A huge number without any, as in a browser that knows no syllables.
 */
export const shortestRest = async (texts: Locator) =>
  Math.min(
    ...(await texts.evaluateAll((elements) =>
      elements.map((element) => {
        const range = document.createRange();
        const tops: number[] = [];
        const parts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        while (parts.nextNode()) {
          const node = parts.currentNode as Text;
          for (let at = 0; at < node.length; at++) {
            range.setStart(node, at);
            range.setEnd(node, at + 1);
            // The first letter of a line also has a box at the end of the line before.
            tops.push([...range.getClientRects()].at(-1)?.top ?? 0);
          }
        }
        const text = element.textContent!;
        const rests = tops.map((top, at) => (at > 0 && top - tops[at - 1]! > 5 ? /^\p{L}*/u.exec(text.slice(at))![0].length : 0));
        return Math.min(...rests.filter((rest, at) => rest > 0 && /\p{L}/u.test(text[at - 1]!)), Number.MAX_SAFE_INTEGER);
      }),
    )),
  );
