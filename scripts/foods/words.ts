import type { TERM_USES } from "@/db/schema/foods";
import { formsOf, termOf, withoutUmlauts } from "@/domain/food-words";
import { OTHER_LOCALES, type OtherLocale } from "@/i18n/locale";
import { SPICE_CATEGORY } from "./own-foods";
import { pluralOf } from "./plurals";
import type { SourceFood } from "./read-source";

/** What people decided about single foods, see data/food-words.json. */
export type Decision = {
  /** The source's name. It protects against IDs that change their meaning in a later version. */
  source: string;
  /** Instead of the generated display name. */
  name?: string;
  /** Other words for exactly this food. */
  same?: string[];
  /** Words that could mean this food, but need a look. */
  suggest?: string[];
  /** Words of the source that mean something else in a recipe, so they only find the food when typing. */
  search?: string[];
  section?: string;
  /** It is never bought, so no list or question ever names it. */
  isTapWater?: boolean;
  /** Why, where that is not obvious. */
  note?: string;
};
export type Decisions = Record<string, Decision>;

/**
 * How a term may be used. One term is "same", "suggest" or "name" for a single food only, so the answer to a
 * recipe never depends on chance. For all others it is "search": found when typing, never proposed.
 */
export type TermUse = (typeof TERM_USES)[number];
export type Terms = Record<string, TermUse>;

const COOKED = /gekocht|gedämpft|gedünstet|gebraten|gebacken|geschmort|geröstet|frittiert|aufgewärmt|zubereitet|hausgemacht/;

/** Remarks that nobody needs to recognise a food. */
const REMARK = /\s*\((?:ohne Zu|Durchschnitt|Mittelwert)[^)]*\)/g;
const IMPLIED = /, (?:roh|trocken)(?= ?(?:$|,|\())/g;

const withoutRemarks = (name: string) => tidy(tidy(name).replace(REMARK, "").replace(IMPLIED, ""));
const withoutBrackets = (name: string) => tidy(withoutRemarks(name).replace(/\s*\((?!Konserve\))[^)]*\)/g, ""));
const tidy = (name: string) => name.replace(/\s+/g, " ").replace(/ ,/g, ",").trim();

/** A short name for each food. Where that would be ambiguous, only the plainest food gets it. */
export function displayNames(foods: SourceFood[], decisions: Decisions): Map<number, string> {
  const names = new Map<number, string>();
  const taken = new Set<string>();
  const give = (id: number, name: string) => {
    names.set(id, name);
    taken.add(name);
  };
  for (const { id } of foods) {
    const name = decisions[id]?.name;
    if (name) give(id, name);
  }
  for (const shorten of [withoutBrackets, withoutRemarks, tidy]) {
    const open = foods.filter(({ id }) => !names.has(id));
    for (const [name, sharing] of groupBy(open, (food) => shorten(food.name))) {
      const plain = sharing.length === 1 ? sharing : sharing.filter((food) => withoutRemarks(food.name) === name);
      if (plain.length === 1 && !taken.has(name)) give(plain[0]!.id, name);
    }
  }
  const nameless = foods.filter(({ id }) => !names.has(id));
  if (nameless.length > 0) throw new Error(`No unique name for ${nameless.map(({ id }) => id).join(", ")}`);
  return names;
}

/** Strong claims come first. Of those that are not certain, all but the first are only a suggestion. */
const CLAIMS = ["decided", "decidedSuggestion", "decidedSearch", "name", "synonym", "beginning"] as const;
type Claim = { food: SourceFood; term: string; kind: (typeof CLAIMS)[number] };

export function termsOf(foods: SourceFood[], names: Map<number, string>, decisions: Decisions, canned: Set<number>): Map<number, Terms> {
  const claims = foods.flatMap((food) => claimsOf(food, names.get(food.id)!, decisions[food.id]));
  const byTerm = groupBy(claims, (claim) => claim.term);
  assertDecidedOnce(byTerm);
  assertFormsAgree(byTerm);
  const terms = new Map<number, Terms>(foods.map(({ id }) => [id, {}]));
  for (const [term, all] of byTerm) {
    const kind = CLAIMS.find((one) => all.some((claim) => claim.kind === one))!;
    const strongest = distinctFoods(all.filter((claim) => claim.kind === kind));
    const isCertain = kind !== "decidedSuggestion" && kind !== "beginning" && strongest.length === 1;
    const winner = strongest.sort(plainestFirst)[0]!;
    for (const { food } of all) {
      const own = terms.get(food.id)!;
      own[term] = food !== winner || kind === "decidedSearch" ? "search" : isCertain ? "same" : "suggest";
    }
  }
  addQualities(foods, terms, canned);
  addPlainSpellings(terms);
  return terms;
}

/** What goes without saying for a food, and what makes it another one, in the way it is kept. */
function impliedBy({ name, category, per100g }: SourceFood, isCanned: boolean): Record<string, TermUse> {
  // A spice weighs so little that its form makes no difference. But it fills no can: "1 can chili" is a dish.
  if (category === SPICE_CATEGORY) return { getrocknet: "same", gemahlen: "same", gerieben: "same", ganz: "same" };
  // Neither does a glass or a can of what counts as nothing, such as water.
  const isInCan = isCanned || Object.values(per100g).every((value) => value === 0);
  const isDry = /, (?:trocken|getrocknet)\b/.test(name);
  const isPreserved = isDry || /Konserve|eingelegt|im Öl|im Wasser, abgetropft/.test(name);
  return {
    ...(isDry && { getrocknet: "same" }), ...(isPreserved && { frisch: "suggest" }), ...(isInCan && { konserve: "same" }),
  };
}

/** "Reis, trocken" is the same as "Reis", but fresh dates are not the dried ones that "Datteln" means. */
function addQualities(foods: SourceFood[], terms: Map<number, Terms>, canned: Set<number>) {
  const taken = new Set([...terms.values()].flatMap(offered));
  for (const food of foods) {
    const own = terms.get(food.id)!;
    for (const term of offered(own)) {
      for (const [quality, use] of Object.entries(impliedBy(food, canned.has(food.id)))) {
        const more = termOf(`${term} ${quality}`);
        const isSaid = /getrocknet|frisch/.test(term) || term.split(" ").includes(quality);
        if (!taken.has(more) && !isSaid) own[more] = own[term] === "same" ? use : "suggest";
      }
    }
  }
}

/** Every term once more as it is typed without umlauts. If that could mean two foods, it needs a look. */
function addPlainSpellings(terms: Map<number, Terms>) {
  const all = [...terms.values()].flatMap((own) => Object.entries(own).map(([term, use]) => ({ own, term, use })));
  for (const [plain, sharing] of groupBy(all, ({ term }) => withoutUmlauts(term))) {
    const claims = sharing.filter(({ use }) => use !== "search");
    // The word itself comes before the words that only look like it.
    const winner = claims.find(({ term }) => term === plain) ?? claims.find(({ use }) => use === "same") ?? claims[0];
    const isCertain = winner?.use === "same" && claims.every(({ own }) => own === winner.own);
    for (const { own } of sharing) own[plain] = own !== winner?.own ? "search" : isCertain ? "same" : "suggest";
  }
}

/** What a food is called in the other languages of the app, and what several of it are. Whatever a word means already comes first. */
export function addNames(terms: Map<number, Terms>, names: ({ food: number } & Record<OtherLocale, string>)[]) {
  const words = names.flatMap(({ food, ...own }) => OTHER_LOCALES.map((locale) => ({ food, word: own[locale], plural: pluralOf(own[locale], locale) })));
  addWords(terms, words);
  // If one of them could be another food as well, so could several.
  const isOffered = ({ food, word }: { food: number; word: string }) => terms.get(food)![termOf(word)] !== "search";
  addWords(terms, words.filter(isOffered).flatMap(({ food, plural }) => (plural ? { food, word: plural } : [])));
}

function addWords(terms: Map<number, Terms>, words: { food: number; word: string }[]) {
  const known = new Map([...terms].flatMap(([food, own]) => offered(own).map((term) => [term, { food, use: own[term]! }] as const)));
  const claims = words.flatMap(({ food, word }) => [termOf(word), withoutUmlauts(termOf(word))].map((term) => ({ food, term })));
  for (const [term, sharing] of groupBy(claims, (claim) => claim.term)) {
    const foods = new Set(sharing.map(({ food }) => food));
    // The search finds the word itself before its singular, so the plural has to mean the same: "Champignons" as "Champignon".
    const meant = known.get(term) ?? formsOf(term).flatMap((form) => known.get(form) ?? [])[0];
    if (meant) terms.get(meant.food)![term] ??= meant.use;
    for (const food of foods) terms.get(food)![term] ??= foods.size === 1 && !meant ? "name" : "search";
  }
}

const offered = (terms: Terms) => Object.keys(terms).filter((term) => terms[term] !== "search");

function assertDecidedOnce(byTerm: Map<string, Claim[]>) {
  const twice = [...byTerm].flatMap(([term, all]) => {
    const deciding = distinctFoods(all.filter(({ kind }) => kind.startsWith("decided")));
    return deciding.length > 1 ? [`"${term}" (${deciding.map(({ id }) => id).join(", ")})`] : [];
  });
  if (twice.length > 0) throw new Error(`Decided for more than one food: ${twice.join(", ")}`);
}

/**
 * "Borlotti-Bohnen" from the source has to mean what was decided for "Borlottibohnen". Whoever sees this
 * error adds the other form to data/food-words.json as well.
 */
function assertFormsAgree(byTerm: Map<string, Claim[]>) {
  const decided = [...byTerm.values()].flatMap((all) => all.filter(({ kind }) => kind.startsWith("decided")));
  const open = [...byTerm.values()].filter((all) => all.every(({ kind }) => !kind.startsWith("decided"))).flat()
    .filter(({ kind }) => kind === "synonym");
  const byForm = groupBy(decided.flatMap((claim) => formsOf(claim.term).map((form) => ({ form, claim }))), ({ form }) => form);
  const problems = open.flatMap((synonym) =>
    formsOf(synonym.term)
      .flatMap((form) => byForm.get(form) ?? [])
      .filter(({ claim }) => claim.food !== synonym.food || claim.kind !== "decided")
      .map(({ claim }) => `"${synonym.term}" (${synonym.food.id}) and "${claim.term}" (${claim.food.id})`),
  );
  if (problems.length > 0) throw new Error(`Decided differently: ${[...new Set(problems)].join(", ")}`);
}

function claimsOf(food: SourceFood, displayName: string, decision?: Decision): Claim[] {
  const claims = (kind: Claim["kind"], words: string[]) =>
    words.map((word) => ({ food, term: termOf(word), kind })).filter(({ term }) => term !== "");
  return [
    ...claims("decided", decision?.same ?? []),
    ...claims("decidedSuggestion", decision?.suggest ?? []),
    ...claims("decidedSearch", decision?.search ?? []),
    ...claims("name", [displayName, withoutRemarks(food.name)]),
    ...claims("synonym", food.synonyms),
    // "Kalb, Filet" and "Kalb" for "Kalb, Filet (medium)"
    ...claims("beginning", [withoutBrackets(food.name), withoutBrackets(food.name).split(",")[0]!]),
  ];
}

const distinctFoods = (claims: Claim[]) => [...new Set(claims.map(({ food }) => food))];

/** Raw before cooked, then the one with the fewest additions. */
function plainestFirst(a: SourceFood, b: SourceFood): number {
  const effort = ({ name }: SourceFood) => (COOKED.test(name) ? 1000 : 0) + name.length;
  return effort(a) - effort(b) || a.id - b.id;
}

export function groupBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}
