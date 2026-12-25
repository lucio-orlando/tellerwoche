import { expect, test } from "vitest";
import { decodeHtml } from "@/server/import/decode-html";

const TEXT = "Züri-Gschnätzlets für 4 – «à la crème», ½ dl Öl, 3 €";
// Every character above that Windows-1252 has outside ISO-8859-1.
const WINDOWS: Record<string, number> = { "–": 0x96, "€": 0x80 };
const windows1252 = (text: string) => Buffer.from([...text].map((char) => WINDOWS[char] ?? char.charCodeAt(0)));

test.each([
  ["the header", "text/html; charset=ISO-8859-1", ""],
  ["the header, in quotes", 'text/html;charset="windows-1252"', ""],
  ["the short meta tag", "text/html", '<meta charset="iso-8859-1">'],
  ["the long meta tag", "text/html", '<META http-equiv="Content-Type" content="text/html; charset=windows-1252">'],
  ["nothing at all", "text/html", ""],
  ["an unknown name", "text/html; charset=klingon", ""],
  ["the header, which counts more than the meta tag", "text/html; charset=latin1", '<meta charset="shift_jis">'],
])("reads old Swiss and German pages by %s", (_name, contentType, meta) => {
  expect(decodeHtml(windows1252(meta + TEXT), contentType)).toBe(meta + TEXT);
});

test.each(["text/html; charset=utf-8", "text/html", "text/html; charset=iso-8859-1"])(
  "reads UTF-8, whatever the header says: %s",
  (contentType) => expect(decodeHtml(Buffer.from(TEXT), contentType)).toBe(TEXT),
);

test("drops the mark at the start of a file", () => {
  expect(decodeHtml(Buffer.from(`\ufeff${TEXT}`), "text/html")).toBe(TEXT);
});

test("one broken character does not spoil a page in UTF-8", () => {
  const broken = Buffer.concat([Buffer.from("Müesli "), Buffer.from([0xe2, 0x82]), Buffer.from(" für alle")]);
  expect(decodeHtml(broken, "text/html; charset=utf-8")).toBe("Müesli \ufffd für alle");
});

test("reads other languages", () => {
  const cyrillic = Buffer.from([0xe1, 0xee, 0xf0, 0xf9]);
  expect(decodeHtml(cyrillic, "text/html; charset=windows-1251")).toBe("борщ");
});
