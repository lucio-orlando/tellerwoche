import { describe, expect, test } from "vitest";
import { numberProblem, parseBarcode } from "@/domain/barcode";

const product = (code: string) => ({ kind: "product", code });

describe("a product", () => {
  test("has a code of 8 or 13 digits", () => {
    expect(parseBarcode("7610200000019")).toEqual(product("7610200000019"));
    expect(parseBarcode("4006381333931")).toEqual(product("4006381333931"));
    expect(parseBarcode("96385074")).toEqual(product("96385074"));
  });

  test("has one code, whether a scanner reports UPC-A or EAN-13", () => {
    expect(parseBarcode("036000291452")).toEqual(product("0036000291452"));
    expect(parseBarcode("0036000291452")).toEqual(product("0036000291452"));
  });

  test("has one code, with or without the zeros that fill up an EAN-8", () => {
    expect(parseBarcode("000096385074")).toEqual(product("96385074"));
    expect(parseBarcode("0000096385074")).toEqual(product("96385074"));
  });

  test.each(["20", "25", "29", "02"])("may be an EAN-8 that begins with %s, as discounters use them", (start) => {
    const code = withCheckDigit(`${start}12345`);
    expect(parseBarcode(code)).toEqual(product(code));
    expect(parseBarcode(`00000${code}`)).toEqual(product(code));
  });

  test("may be typed with the spaces printed below the bars", () => {
    expect(parseBarcode(" 7 610200 000019\n")).toEqual(product("7610200000019"));
  });

  test.each([
    ["hyphens", "7-610200-000019"],
    ["longer dashes and spaces", "7 – 610200\u2011000019"],
    ["characters that nobody sees", "\u202a7610\u200b200\u00ad000019\u202c\ufeff"],
  ])("may be pasted with %s", (_, raw) => {
    expect(parseBarcode(raw)).toEqual(product("7610200000019"));
  });

  test("keeps its code when that is read again", () => {
    for (const raw of ["7610200000019", "036000291452", "000096385074"]) {
      const first = parseBarcode(raw);
      if (first?.kind !== "product") throw new Error("Not a product");
      expect(parseBarcode(first.code)).toEqual(first);
    }
  });
});

test("every single wrong digit is noticed", () => {
  for (const code of ["7610200000019", "036000291452", "96385074"]) {
    for (const [i, digit] of [...code].entries()) {
      for (const other of "0123456789") {
        if (other !== digit) expect(parseBarcode(code.slice(0, i) + other + code.slice(i + 1))).toBeNull();
      }
    }
  }
});

test.each([
  ["nothing", ""],
  ["one digit", "0"],
  ["10 digits", "7610200000"],
  ["14 digits", "17610200000016"],
  ["a letter", "761020000001x"],
  ["a sign", "-96385074"],
  ["a hyphen at the end", "96385074-"],
  ["other digits", "٩٦٣٨٥٠٧٤"],
  ["zeros for an EAN-8", "00000000"],
  ["zeros for an EAN-13", "0000000000000"],
  ["very many digits", "9".repeat(100_000)],
  ["very many spaces", `96385074${" ".repeat(100_000)}`],
])("%s: no barcode", (_, raw) => {
  expect(parseBarcode(raw)).toBeNull();
});

test.each([
  ["7610200337450", null],
  ["7 610200 337450", null],
  [" 9638 5074 ", null],
  ["036000291452", null],
  ["2100000012343", null],
  ["", "incomplete"],
  ["761020033745", "mistyped"],
  ["76102003374", "incomplete"],
  ["76102003374500", "incomplete"],
  ["7610200337451", "mistyped"],
  ["96385075", "mistyped"],
  ["Milch", "incomplete"],
  ["-7610200337450", "incomplete"],
  ["7-610200-337451", "mistyped"],
  ["00000000", "mistyped"],
])("the problem with '%s' is %s", (typed, problem) => {
  expect(numberProblem(typed)).toBe(problem);
});

describe("a label printed by a shop", () => {
  test.each(["20", "21", "25", "29"])("begins with %s", (start) => {
    expect(parseBarcode(withCheckDigit(`${start}1234512345`))).toEqual({ kind: "shop_label" });
  });

  test("is the same as UPC-A and as EAN-13", () => {
    const upc = withCheckDigit("21234512345");
    expect(parseBarcode(upc)).toEqual({ kind: "shop_label" });
    expect(parseBarcode(`0${upc}`)).toEqual({ kind: "shop_label" });
  });

  test("ends where other numbers begin", () => {
    for (const start of ["19", "30"]) {
      const code = withCheckDigit(`${start}1234512345`);
      expect(parseBarcode(code)).toEqual(product(code));
    }
  });

  test("still needs its check digit", () => {
    const code = withCheckDigit("201234512345");
    expect(parseBarcode(code.slice(0, -1) + ((Number(code.at(-1)) + 1) % 10))).toBeNull();
  });
});

/** Tries out which last digit fits, by the rule as the standard words it. */
function withCheckDigit(digits: string): string {
  const reversed = [...digits].reverse().map(Number);
  const total = reversed.reduce((sum, digit, i) => sum + digit * (i % 2 === 0 ? 3 : 1), 0);
  return digits + ((10 - (total % 10)) % 10);
}
