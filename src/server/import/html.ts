import { defaultTreeAdapter, parse, type DefaultTreeAdapterTypes as Tree } from "parse5";

const MAX_NODES = 200_000;

class TooManyNodesError extends Error {}

/**
 * Reads HTML as browsers do. The standard repeats unclosed formatting in every paragraph, so a small
 * page can turn into billions of elements. It therefore stops at a limit and returns what it has
 * until then. Walk through the result without recursion, as it can be deep.
 */
export function parseHtml(html: string): Tree.Document {
  // Every tag and comment has at least three characters. The rest is for the elements around them.
  let nodesLeft = Math.min(MAX_NODES, html.length / 3 + 10);
  const count = () => {
    if (--nodesLeft < 0) throw new TooManyNodesError();
  };
  const document = defaultTreeAdapter.createDocument();
  try {
    parse(html, {
      treeAdapter: {
        ...defaultTreeAdapter,
        createDocument: () => document,
        createElement(...args) {
          count();
          return defaultTreeAdapter.createElement(...args);
        },
        createCommentNode(...args) {
          count();
          return defaultTreeAdapter.createCommentNode(...args);
        },
      },
    });
  } catch (error) {
    if (!(error instanceof TooManyNodesError)) throw error;
  }
  return document;
}

/** All elements in the order of the page. */
export function* elementsOf(root: Tree.Document): Generator<Tree.Element> {
  const stack: Tree.Node[] = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if ("tagName" in node) yield node;
    if ("childNodes" in node) for (const child of node.childNodes.toReversed()) stack.push(child);
  }
}

const words = (names: string) => new Set(names.split(" "));
const BLOCKS = words(
  "address article aside blockquote br caption dd details div dl dt fieldset figcaption figure footer form " +
    "h1 h2 h3 h4 h5 h6 header hr legend li main nav ol option p pre section summary table title tr ul",
);
const CELLS = words("td th");
const CODE = words("script style noscript template iframe svg");

type LineOptions = {
  /** Elements to leave out, in addition to code. */
  without?: ReadonlySet<string>;
  /** Whether a line break in the source starts a new line, unlike in a browser. */
  keepBreaks?: boolean;
};

/** The text a reader sees, one line per block, without empty lines. */
export function linesOf(root: Tree.Document, { without, keepBreaks = false }: LineOptions = {}): string[] {
  const parts: string[] = [];
  // Holds nodes to visit and text that comes after them.
  const stack: (Tree.Node | string)[] = [root];
  while (stack.length > 0) {
    const item = stack.pop()!;
    if (typeof item === "string") parts.push(item);
    else if ("value" in item) parts.push(keepBreaks ? item.value : item.value.replaceAll("\n", " "));
    else if ("childNodes" in item && !CODE.has(item.nodeName) && !without?.has(item.nodeName)) {
      const gap = BLOCKS.has(item.nodeName) ? "\n" : CELLS.has(item.nodeName) ? " " : "";
      parts.push(gap);
      stack.push(gap);
      for (const child of item.childNodes.toReversed()) stack.push(child);
    }
  }
  return tidyLines(parts.join(""));
}

/**
 * Plain text from a value that may contain HTML, or HTML that was encoded once too often. The
 * result can still contain characters like "<", so it is never to be used as HTML.
 */
export function textLines(value: string): string[] {
  let lines = [value];
  for (let round = 0; round < 3; round++) {
    lines = lines.flatMap((line) => (/[<&]/.test(line) ? withoutMarkup(line) : line));
  }
  return tidyLines(lines.join("\n"));
}

/** All elements of HTML, with old ones that recipes still contain. */
const ELEMENTS =
  "a abbr acronym address area article aside audio b base bdi bdo big blockquote body br button canvas caption " +
  "center cite code col colgroup data datalist dd del details dfn dialog dir div dl dt em embed fieldset figcaption " +
  "figure font footer form frame frameset h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd " +
  "label legend li link main map mark menu meta meter nav nobr noscript object ol optgroup option output p param " +
  "picture pre progress q rp rt ruby s samp script search section select slot small source span strike strong style " +
  "sub summary sup svg table tbody td template textarea tfoot th thead time title tr track tt u ul var video wbr";
/** Elements of other programs. Word leaves "<o:p></o:p>" behind. */
const FOREIGN = "[a-z][a-z0-9]*[:-][a-z0-9:-]*/?>";
/** In "Hackfleisch <ca. 500 g", a browser would see a tag that takes the rest of the text with it. */
const NO_TAG = new RegExp(`<(?![/!][a-z[-]|(?:${ELEMENTS.replaceAll(" ", "|")})(?:[\\s/>]|$)|${FOREIGN})`, "gi");

function withoutMarkup(text: string): string[] {
  const html = text.replace(NO_TAG, "&lt;");
  // Without tags for lines, the line breaks of the source are all there is.
  return linesOf(parseHtml(html), { keepBreaks: !/<(br|p|li|div)\b/i.test(html) });
}

/** At most `max` characters, and no half of a pair, which the database would refuse or garble. */
export const cut = (text: string, max: number) => text.slice(0, max).replace(/[\ud800-\udbff]$/, "").toWellFormed();

/** The lines of a text that is no HTML, for example because somebody typed it. "<" means nothing in it. */
export const tidyLines = (text: string) =>
  text
    // Control characters, which the database refuses, soft hyphens, and marks that change the direction of writing.
    .replace(/[\0-\x08\x0e-\x1f\x7f-\x9f\xad\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069]/g, "")
    .split(/[\r\n]/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
