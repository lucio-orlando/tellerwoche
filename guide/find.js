// What the search of the guide finds. No page is needed for it, so that unit tests can try it, see search.js.

/** Words that say nothing about what somebody looks for. */
const SMALL = new Set(
  "a about after all am an and any are as at be been can could did do does for from get gets got had has have how i if in into is it its me my no not of on one or our should so some that the their them then there they this to us was we what when where which who why will with would you your".split(" "),
);
const MOST = 12;

const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const wordsOf = (text) => plain(text).match(/[a-z0-9]+/g) ?? [];
/** Without its ending, so that `updating` is found for `update`, and `ports` for `port`. */
const stemOf = (word) => word.replace(/(?<=.{3})(ings?|ed|es|e|s)$/, "");

function stemsOf(typed) {
  const words = wordsOf(typed);
  const telling = words.filter((word) => !SMALL.has(word));
  return [...new Set((telling.length ? telling : words).map(stemOf))];
}

/** How well a word fits. Its beginning alone counts little, but finds something while somebody is still typing. */
const fits = (stem, words, whole) => {
  let best = 0;
  for (const word of words) {
    if (stemOf(word) === stem) return whole;
    if (word.startsWith(stem)) best = whole / 8;
  }
  return best;
};

/** Takes all places of the guide, and gives back what finds the best ones for what somebody has typed. */
export function prepare(places) {
  const known = places.map((place) => ({ place, title: wordsOf(place.title), words: wordsOf(place.words), path: wordsOf(place.path), text: wordsOf(place.text) }));
  return (typed) => {
    const stems = stemsOf(typed);
    const phrase = ` ${wordsOf(typed).join(" ")} `;
    const found = known.map(({ place, title, words, path, text }) => {
      const points = stems.map((stem) => Math.max(fits(stem, title, 12), fits(stem, words, 10), fits(stem, path, 3), fits(stem, text, 2)));
      const isWhole = phrase.trim().includes(" ") && ` ${title.join(" ")} `.includes(phrase);
      const sum = points.reduce((all, one) => all + one, isWhole ? 12 : 0);
      // A short title that fits is more about it than a long one.
      return { place, hits: points.filter(Boolean).length, sum: sum + (sum > 0 ? 1 / (title.length + 1) : 0) };
    });
    const most = Math.max(...found.map(({ hits }) => hits));
    // Whoever types several words finds what has the most of them.
    return most ? found.filter(({ hits }) => hits === most).sort((a, b) => b.sum - a.sum).slice(0, MOST).map(({ place }) => place) : [];
  };
}

/** A part of the text around the first word that was looked for, in pieces, so that such words can be marked. */
export function excerptOf(text, typed, length = 120) {
  const stems = stemsOf(typed);
  const isFound = (word) => stems.some((stem) => plain(word).startsWith(stem));
  const words = [...text.matchAll(/[\p{L}\p{N}]+/gu)];
  const first = words.find(([word]) => isFound(word));
  let start = first && first.index > length / 2 ? first.index - Math.round(length / 3) : 0;
  if (start > 0) start = text.indexOf(" ", start) + 1;
  let end = text.length;
  if (end > start + length) end = text.lastIndexOf(" ", start + length);

  const pieces = [];
  const add = (piece, found) => {
    if (piece) pieces.push({ text: piece, isFound: found });
  };
  let at = start;
  for (const { 0: word, index } of words) {
    if (index < start || index + word.length > end || !isFound(word)) continue;
    add(text.slice(at, index), false);
    add(word, true);
    at = index + word.length;
  }
  add(text.slice(at, end), false);
  if (start > 0) pieces[0].isFound ? pieces.unshift({ text: "… ", isFound: false }) : (pieces[0].text = `… ${pieces[0].text}`);
  if (end < text.length) pieces.at(-1).isFound ? add(" …", false) : (pieces.at(-1).text += " …");
  return pieces;
}
