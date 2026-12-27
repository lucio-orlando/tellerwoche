// Converts the Excel file of the Swiss Food Composition Database into data/foods.json, which the app ships:
//   npm run foods:build -- data/source/swiss-foods-7.1.xlsx
// The file comes from https://naehrwertdaten.ch/de/downloads/ and is not part of the repository.
import { readFile, writeFile } from "node:fs/promises";
import { readSheet } from "read-excel-file/node";
import { convertFoods, print } from "./foods/convert";
import type { Cell } from "./foods/read-source";

const SHEET = "Generische Lebensmittel";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run foods:build -- <file.xlsx>");
  process.exit(1);
}

const readJson = async (name: string) => JSON.parse(await readFile(`data/${name}`, "utf8"));
const rows = (await readSheet(file, SHEET)) as Cell[][];
const { data, skipped } = convertFoods(
  rows,
  await readJson("food-words.json"),
  await readJson("portions.json"),
  await readJson("own-foods.json"),
  await readJson("translations.json"),
  await readJson("no-liquid.json"),
  await readJson("food-names.json"),
);
await writeFile("data/foods.json", print(data));
console.log(`${data.foods.length} foods written, ${skipped.length} skipped`);
for (const { id, name, reason } of skipped) console.log(`  ${id} ${name}: ${reason}`);
