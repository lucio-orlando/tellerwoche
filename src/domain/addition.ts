import { kindsOf } from "./line-words";

/** In Italian, "e more" are blackberries. */
const EXTRA = String.raw`mehr|(?<!(?<!\p{L})e )more|m[aá]s|plus|più|encore|en plus|supplémentaires?|altr[aoei]|zusätzlich\p{L}*|additional|adicional|extra(?! (?:virgin|virgen|vergine|nativ))`;
const SOME = "etwas|wenig|bisschen|some|little|bit|poco|algo|peu|po[’']?";
/** "plus etwas mehr", and which word follows. */
const ADDED = new RegExp(
  String.raw`(?<![^ ,;(])(?:(plus|sowie|m[aá]s|più|ainsi que|\+)|und|and|y|et|e|&) ((?:(?:${EXTRA}|${SOME}|noch|eine?n?|an?|une?|una|of|de|di|del) )*)(?=(\p{L}*))`,
  "giu",
);
const [SAYS_EXTRA, SAYS_SOME] = [EXTRA, SOME].map((words) => new RegExp(String.raw`(?<!\p{L})(?:${words})(?!\p{L})`, "iu")) as [RegExp, RegExp];
const NUMBER = /\p{N}/u;
/** Every "plus" is compared with all that stands around it, which takes long in a long text. */
const MAX_LENGTH = 500;

/**
 * "200 g Butter, plus etwas mehr für die Form": what is added has no amount, so the 200 g are about the rest.
 * `own` is the line without the addition. `named` keeps what it is for, as that can also name another food.
 *
 * "Und" alone adds nothing: "für den Teig und die Form" shares the amount. "Etwas für die Form" can be a part of it.
 */
export function readAddition(line: string): { own: string; named: string } {
  if (line.length > MAX_LENGTH) return { own: line, named: line };
  const text = line.normalize("NFC");
  for (const { index, 0: { length }, 1: plus, 2: words = "", 3: next } of text.matchAll(ADDED)) {
    const [before, after] = [text.slice(0, index), text.slice(index + length)];
    if (!NUMBER.test(before) || NUMBER.test(after)) continue;
    const [isExtra, isSome] = [SAYS_EXTRA, SAYS_SOME].map((said) => said.test(words));
    // To compare the names takes long, so only where it decides something.
    const again = next && (isExtra || isSome || plus) ? namedAgain(after, before) : "";
    if (!isExtra && !(plus ? isSome || again : isSome && again)) continue;
    const end = after.search(/[,;:()[\]]/);
    return { own: before + (end < 0 ? "" : after.slice(end)), named: `${before}, ${after.slice(again.length)}` };
  }
  return { own: line, named: line };
}

/** The words at the start of a text that name the food of the text before it. */
function namedAgain(text: string, before: string): string {
  const words = before.toLowerCase().split(/[^\p{L}]+/u);
  const kinds = kindsOf(words);
  const names = new Set(words.filter((_word, index) => kinds[index] === "telling"));
  let end = 0;
  for (const { 0: word, index } of text.matchAll(/\p{L}+ ?/gu)) {
    if (index !== end || !names.has(word.trim().toLowerCase())) break;
    end += word.length;
  }
  return text.slice(0, end);
}
