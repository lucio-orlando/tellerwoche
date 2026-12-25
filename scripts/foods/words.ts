import { termOf } from "@/domain/food-words";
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
};
export type Decisions = Record<string, Decision>;

/**
 * How a term may be used. One term is "same" or "suggest" for a single food only, so the answer to a
 * recipe never depends on chance. For all others it is "search": found when typing, never proposed.
 */
export type TermUse = "same" | "suggest" | "search";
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

export function termsOf(foods: SourceFood[], names: Map<number, string>, decisions: Decisions): Map<number, Terms> {
  const claims = foods.flatMap((food) => claimsOf(food, names.get(food.id)!, decisions[food.id]));
  const byTerm = groupBy(claims, (claim) => claim.term);
  assertDecidedOnce(byTerm);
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
  return terms;
}

function assertDecidedOnce(byTerm: Map<string, Claim[]>) {
  const twice = [...byTerm].flatMap(([term, all]) => {
    const deciding = distinctFoods(all.filter(({ kind }) => kind.startsWith("decided")));
    return deciding.length > 1 ? [`"${term}" (${deciding.map(({ id }) => id).join(", ")})`] : [];
  });
  if (twice.length > 0) throw new Error(`Decided for more than one food: ${twice.join(", ")}`);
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
