// Writes tests/fixtures/swiss-foods.xlsx: the title, the credit, the headers and ten foods.
//   npm run foods:sample -- data/source/swiss-foods-7.1.xlsx
import { mkdir, writeFile } from "node:fs/promises";
import { strToU8, zipSync } from "fflate";
import { readSheet } from "read-excel-file/node";
import { FOOD_SOURCE } from "@/domain/food-source";
import type { Cell } from "./foods/read-source";

const SHEET = "Generische Lebensmittel";
/** Among them one with traces, one below what can be measured, two with a density and one that is cooked. */
const FOODS = [368, 355, 22, 427, 1066, 591, 62, 378, 426, 14281];
const HEADER_ROWS = 3;

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run foods:sample -- <file.xlsx>");
  process.exit(1);
}

const rows = (await readSheet(file, SHEET)) as Cell[][];
const sample = rows.filter(([id], index) => index < HEADER_ROWS || FOODS.includes(Number(id)));
// The second row is empty in the source.
sample[1] = [`Quelle: ${FOOD_SOURCE.title}, ${FOOD_SOURCE.publisher}, ${FOOD_SOURCE.url}`];
await mkdir("tests/fixtures", { recursive: true });
await writeFile("tests/fixtures/swiss-foods.xlsx", workbook(sample));

/** The smallest file that spreadsheet programs open, so that no library for writing is needed. */
function workbook(cells: Cell[][]): Uint8Array {
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const relations = "http://schemas.openxmlformats.org/package/2006/relationships";
  const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const parts = {
    "[Content_Types].xml":
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/></Types>`,
    "_rels/.rels": `<Relationships xmlns="${relations}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="${main}" xmlns:r="${office}"><sheets><sheet name="${SHEET}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${relations}"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<worksheet xmlns="${main}"><sheetData>${cells.map(rowXml).join("")}</sheetData></worksheet>`,
  };
  // A fixed date, so that the same source always gives the same file.
  return zipSync(Object.fromEntries(Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)])), {
    mtime: "2026-01-01",
  });
}

function rowXml(row: Cell[], index: number): string {
  const cells = row.map((cell, column) => cellXml(cell, `${columnName(column)}${index + 1}`));
  return `<row r="${index + 1}">${cells.join("")}</row>`;
}

function cellXml(cell: Cell, at: string): string {
  if (cell === null) return "";
  if (typeof cell === "number") return `<c r="${at}"><v>${cell}</v></c>`;
  return `<c r="${at}" t="inlineStr"><is><t>${escaped(String(cell))}</t></is></c>`;
}

function escaped(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** 0 is A, 26 is AA. */
function columnName(index: number): string {
  const before = index >= 26 ? columnName(Math.floor(index / 26) - 1) : "";
  return before + String.fromCharCode(65 + (index % 26));
}
