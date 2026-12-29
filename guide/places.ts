import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { CHAPTERS } from "./pages";

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

/** Something that the search can find: a section, what stands below a heading in it, or one of several choices. */
export type Place = {
  file: string;
  id: string;
  /** The number of its chapter, and so its colour. */
  day: number;
  title: string;
  /** The section around it. Empty for a section itself. */
  path: string;
  /** Other words that people use for it, from `words` in the pages. */
  words: string;
  text: string;
};

const INLINE = new Set(["a", "code", "em", "span", "strong", "var", "wbr"]);

const isElement = (node: Node): node is Element => "attrs" in node;
const childrenOf = (node: Node): Node[] => ("childNodes" in node ? node.childNodes : []);
const attribute = (element: Element, name: string) => element.attrs.find((one) => one.name === name)?.value ?? "";
const isHeading = (element: Element) => /^h[234]$/.test(element.tagName);
const elementsIn = (node: Node): Element[] => childrenOf(node).flatMap((child) => (isElement(child) ? [child, ...elementsIn(child)] : []));
const wordsIn = (node: Node): string => {
  if ("value" in node) return node.value;
  if (isElement(node) && isAside(node)) return "";
  const words = childrenOf(node).map(wordsIn).join("");
  return isElement(node) && INLINE.has(node.tagName) ? words : ` ${words} `;
};
/** What the pages say to whoever looks at them, but what nobody searches for. */
const isAside = (element: Element) => element.attrs.some(({ name }) => name === "data-copy") || ["example", "origin"].includes(attribute(element, "class"));
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

function placesOn(file: string, html: string): Place[] {
  const day = CHAPTERS.findIndex((chapter) => chapter.file === file);
  const page = elementsIn(parse(html));
  const places: Place[] = [];
  /** What is only shown for a choice, such as a kind of proxy, is found under that choice. */
  const shownFor = (name: string, choice: string) => page.filter((element) => attribute(element, name).split(" ").includes(choice)).map(wordsIn).join(" ");

  for (const section of page.filter((element) => element.tagName === "section" && attribute(element, "class").split(" ").includes("part"))) {
    const addPlace = (id: string, title: string, path: string, words: string, text = "") => {
      const place = { file, id, day, title: tidy(title), path, words, text };
      places.push(place);
      return place;
    };
    let current: Place | undefined;

    /** Reads on from element to element. What follows a heading belongs to it, up to the end of what it stands in. */
    const read = (node: Node) => {
      for (const child of childrenOf(node)) {
        const around = current;
        if (!isElement(child)) {
          if (current && "value" in child) current.text += child.value;
        } else if (child.tagName === "h2") {
          current = addPlace(attribute(section, "id"), wordsIn(child), "", attribute(section, "data-words"));
        } else if (isHeading(child)) {
          // The name of a setting is a link to its row.
          const id = attribute(child, "id") || attribute(elementsIn(child)[0]!, "href").slice(1);
          current = addPlace(id, wordsIn(child), places.findLast(({ path }) => !path)!.title, attribute(child, "data-words"));
        } else if (child.tagName === "label") {
          const [input, name] = ["input", "strong"].map((tag) => elementsIn(child).find(({ tagName }) => tagName === tag)!);
          addPlace(attribute(input!, "id"), wordsIn(name!), around!.title, "", wordsIn(child).replace(wordsIn(name!), "") + shownFor("data-way", attribute(input!, "value")));
        } else if (child.tagName === "button") {
          if (attribute(child, "id")) addPlace(attribute(child, "id"), wordsIn(child), around!.title, "", shownFor("data-for", attribute(child, "data-system")));
        } else if (!attribute(child, "data-way") && !attribute(child, "data-for") && !isAside(child)) {
          const space = INLINE.has(child.tagName) ? "" : " ";
          if (current) current.text += space;
          read(child);
          current!.text += space;
          // The title of a section stands in an element of its own, and that of a setting as well.
          if (!/^(div|header)$/.test(child.tagName)) current = around;
        }
      }
    };
    read(section);
  }
  return places.map((place) => ({ ...place, text: tidy(place.text) }));
}

/** Everything that the search can find, in the order of the guide. */
export const placesOf = (pages: Map<string, string>) => [...pages].flatMap(([file, html]) => (file === "index.html" ? [] : placesOn(file, html)));
