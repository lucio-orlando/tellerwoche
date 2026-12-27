import { FOOD_SOURCE } from "@/domain/food-source";
import { type Macros, NUTRIENTS } from "@/domain/nutrition";
import { type Extras, EXTRAS, NO_EXTRAS } from "@/domain/strengths";

export type Cell = string | number | boolean | Date | null;

/** One food as the source has it, with values per 100 g. */
export type SourceFood = {
  id: number;
  name: string;
  synonyms: string[];
  category: string;
  /** Grams per millilitre, for liquids and a few others. */
  density: number | null;
  per100g: Macros;
  extras: Extras;
};
export type Skipped = { id: number; name: string; reason: string };

const COLUMNS = {
  id: "ID",
  name: "Name",
  synonyms: "Synonyme",
  category: "Kategorie",
  density: "Dichte",
  base: "Bezugseinheit",
  kcal: "Energie, Kilokalorien (kcal)",
  protein: "Protein (g)",
  fat: "Fett, total (g)",
  carbs: "Kohlenhydrate, verfügbar (g)",
  fibre: "Nahrungsfasern (g)",
  saturatedFat: "Fettsäuren, gesättigt (g)",
} as const;
type Column = keyof typeof COLUMNS;
type Values = Record<Column, Cell>;

const HEADER_ROW = 2;

/** Reads the sheet of generic foods. Foods that lack one of the `Macros` are skipped, never filled with a guess. */
export function readSource(rows: Cell[][]): { foods: SourceFood[]; skipped: Skipped[] } {
  const title = String(rows[0]?.[0]);
  if (!title.startsWith(FOOD_SOURCE.title) || !title.includes(`V ${FOOD_SOURCE.version} `)) {
    throw new Error(`Expected ${FOOD_SOURCE.title} V ${FOOD_SOURCE.version}, found "${title}"`);
  }
  const positions = positionsOf(rows[HEADER_ROW] ?? []);
  const foods: SourceFood[] = [];
  const skipped: Skipped[] = [];
  for (const row of rows.slice(HEADER_ROW + 1)) {
    if (row.every((cell) => cell === null)) continue;
    const values = Object.fromEntries(positions.map(([column, at]) => [column, row[at] ?? null])) as Values;
    const [id, name] = [Number(values.id), text(values.name)];
    const food = foodOf(id, name, values);
    if (typeof food === "string") skipped.push({ id, name, reason: food });
    else foods.push(food);
  }
  return { foods, skipped };
}

/** By the text of the header, as the order may change. The derivation and origin of values have headers that repeat. */
function positionsOf(header: Cell[]): [Column, number][] {
  const positions = Object.entries(COLUMNS).map(([column, title]) => [column, header.indexOf(title), title] as const);
  const missing = positions.filter(([, at]) => at < 0).map(([, , title]) => title);
  if (missing.length > 0) throw new Error(`Columns not found: ${missing.join(", ")}`);
  return positions.map(([column, at]) => [column as Column, at]);
}

/** The food, or why it cannot be used. */
function foodOf(id: number, name: string, values: Values): SourceFood | string {
  const density = amountOf(values.density);
  const factor = per100gFactor(text(values.base), density);
  if (factor === null) return "given per 100 ml without a density";
  const per100g = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  for (const nutrient of NUTRIENTS) {
    const amount = amountOf(values[nutrient]);
    if (amount === null) return `no value for ${COLUMNS[nutrient]}`;
    per100g[nutrient] = rounded(amount * factor);
  }
  const extras = { ...NO_EXTRAS };
  for (const extra of EXTRAS) {
    const amount = amountOf(values[extra]);
    extras[extra] = amount === null ? null : rounded(amount * factor);
  }
  const synonyms = text(values.synonyms).split(";").map((synonym) => synonym.trim()).filter(Boolean);
  return { id, name, synonyms, category: text(values.category), density: density && rounded(density), per100g, extras };
}

function per100gFactor(base: string, density: number | null): number | null {
  if (/^pro 100 ?g\b/.test(base)) return 1;
  if (/^pro 100 ?ml\b/.test(base)) return density && 1 / density;
  throw new Error(`Unknown reference amount "${base}"`);
}

/** Traces and amounts below what can be measured are 0. Null means that the source has no value. */
function amountOf(cell: Cell): number | null {
  if (typeof cell === "number") return cell;
  const value = text(cell);
  if (value === "" || value === "k.A.") return null;
  if (value === "Sp." || value === "Spuren" || value.startsWith("<")) return 0;
  const amount = Number(value);
  if (Number.isNaN(amount)) throw new Error(`Unknown value "${value}"`);
  return amount;
}

const text = (cell: Cell) => (cell === null ? "" : String(cell).trim());

/** Without the noise of binary fractions, such as 1.0900000000000001. */
const rounded = (amount: number) => Number(amount.toFixed(4));
