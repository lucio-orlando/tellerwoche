import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { InvalidImageError, toWebp } from "@/server/import/images";
import { animatedPicture, colourAt, hugePicture, phonePicture, picture } from "../pictures";

const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic\0\0\0\0mif1heic"), Buffer.alloc(100)]);

describe("a picture", () => {
  test.each(["jpeg", "png", "webp", "avif"] as const)("in %s becomes WebP", async (format) => {
    const result = await toWebp(await picture().toFormat(format).toBuffer());
    expect(await sharp(result).metadata()).toMatchObject({ format: "webp", width: 40, height: 20 });
    expect([await colourAt(result, 5, 10), await colourAt(result, 35, 10)]).toEqual(["red", "blue"]);
  });

  test("is made smaller, but never larger", async () => {
    const wide = await toWebp(await picture(3200, 1000).jpeg().toBuffer());
    expect(await sharp(wide).metadata()).toMatchObject({ width: 1600, height: 500 });
    const high = await toWebp(await picture(1000, 3200).jpeg().toBuffer());
    expect(await sharp(high).metadata()).toMatchObject({ width: 500, height: 1600 });
  });

  test("is turned upright and loses everything about its origin", async () => {
    const original = await phonePicture();
    expect(await sharp(original).metadata()).toMatchObject({ orientation: 6, width: 40, height: 20 });
    expect(original.includes("Testphone") && original.includes("Zuhause")).toBe(true);

    const result = await toWebp(original);
    const { width, height, orientation, exif, xmp, iptc } = await sharp(result).metadata();
    expect({ width, height, orientation, exif, xmp, iptc }).toEqual({ width: 20, height: 40 });
    expect([await colourAt(result, 10, 5), await colourAt(result, 10, 35)]).toEqual(["red", "blue"]);
    for (const trace of ["Testphone", "Zuhause", "EXIF", "XMP "]) expect(result.includes(trace)).toBe(false);
  });

  test("that moves keeps its first frame", async () => {
    const original = await animatedPicture("webp");
    expect((await sharp(original).metadata()).pages).toBe(2);
    const result = await toWebp(original);
    expect(await sharp(result).metadata()).toMatchObject({ width: 40, height: 20 });
    expect((await sharp(result).metadata()).pages ?? 1).toBe(1);
    expect(await colourAt(result, 5, 10)).toBe("red");
  });
});

describe("refused", () => {
  test.each<[string, () => Buffer | Promise<Buffer>]>([
    ["nothing", () => Buffer.alloc(0)],
    ["a page", () => Buffer.from("<!doctype html><p>Kein Bild")],
    ["SVG", () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><path d="M0 0h9"/></svg>')],
    ["GIF", () => animatedPicture("gif")],
    ["TIFF", () => picture().tiff().toBuffer()],
    ["HEIC", () => HEIC],
    ["the start of a JPEG only", async () => (await picture(800, 800).jpeg().toBuffer()).subarray(0, 700)],
    ["a tiny file with enormous dimensions", () => hugePicture(30_000)],
    ["a complete one just over the limit", () => picture(6_400, 6_400).png().toBuffer()],
  ])("%s", async (_name, build) => {
    await expect(toWebp(await build())).rejects.toThrow(InvalidImageError);
  });
});

test("converts one at a time and refuses when too many wait", async () => {
  const input = await picture(1000, 1000).jpeg().toBuffer();
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => toWebp(input)));
  expect(results.map(({ status }) => status)).toEqual([...Array(6).fill("fulfilled"), ...Array(4).fill("rejected")]);
});
