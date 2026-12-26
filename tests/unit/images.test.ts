import { execFile, type ExecFileOptions } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp, { type Sharp } from "sharp";
import { describe, expect, test, vi } from "vitest";
import { InvalidImageError, toWebp } from "@/server/import/images";
import { animatedPicture, colourAt, hugePicture, phonePicture, picture } from "../pictures";

vi.mock("node:child_process", { spy: true });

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
  ])("%s", async (_name, build) => {
    await expect(toWebp(await build())).rejects.toThrow(InvalidImageError);
  });
});

describe("large pictures, by how much memory their kind needs", () => {
  const large = (width: number, height: number, alpha = false) => {
    const flat = sharp({ create: { width, height, channels: 3, background: "#a33" } });
    return alpha ? flat.ensureAlpha(0.5) : flat;
  };
  const deep = (width: number, height: number) => large(width, height).toColourspace("rgb16");
  const quick = { effort: 0 };

  test.each<[string, () => Sharp]>([
    ["a phone's JPEG with 48 megapixels", () => large(8064, 6048).jpeg()],
    ["a progressive JPEG with 12", () => large(4000, 3000).jpeg({ progressive: true })],
    ["a PNG with 24", () => large(6000, 4000).png()],
    ["an interlaced PNG with 12", () => large(4000, 3000).png({ progressive: true })],
    ["a WebP with 24", () => large(6000, 4000).webp(quick)],
    ["an AVIF in 4K", () => large(3840, 2160).avif(quick)],
    ["a transparent AVIF in Full HD", () => large(1920, 1080, true).avif(quick)],
    ["an AVIF in Full HD with deep colours", () => deep(1920, 1080).avif({ ...quick, bitdepth: 10 })],
  ])("%s is fine", async (_name, build) => {
    const { format, width, height } = await sharp(await toWebp(await build().toBuffer())).metadata();
    expect([format, Math.max(width, height)]).toEqual(["webp", 1600]);
  }, 30_000);

  test.each<[string, () => Sharp]>([
    ["a JPEG over 50 megapixels", () => large(8000, 6300).jpeg()],
    ["a progressive JPEG over 16", () => large(4100, 4000).jpeg({ progressive: true })],
    ["a PNG over 25", () => large(6000, 4200).png()],
    ["an interlaced PNG over 16", () => large(4100, 4000).png({ progressive: true })],
    ["a PNG with deep colours over 8", () => deep(3000, 2700).png()],
    ["a WebP over 25", () => large(6000, 4200).webp(quick)],
    ["an AVIF over 8.5", () => large(3000, 2900).avif(quick)],
    ["a transparent AVIF over 6", () => large(3000, 2100, true).avif(quick)],
    ["an AVIF with deep colours over 4", () => deep(2100, 2000).avif({ ...quick, bitdepth: 10 })],
  ])("%s is refused", async (_name, build) => {
    await expect(toWebp(await build().toBuffer())).rejects.toThrow(InvalidImageError);
  }, 30_000);
});

test("the program that converts gets no settings of the app", async () => {
  await toWebp(await picture().png().toBuffer());
  const options = vi.mocked(execFile).mock.lastCall![2] as ExecFileOptions;
  expect(Object.keys(options.env!)).toEqual(["NODE_ENV"]);
});

test("a missing program is a fault of ours, not of the picture", async () => {
  const cwd = vi.spyOn(process, "cwd").mockReturnValue("/nowhere");
  await expect(toWebp(await picture().png().toBuffer())).rejects.not.toBeInstanceOf(InvalidImageError);
  cwd.mockRestore();
});

describe("a program that is ended from outside", () => {
  /** Lets the app find another program, which ends itself. */
  async function endedBy(signal: NodeJS.Signals) {
    const root = await mkdtemp(join(tmpdir(), "tellerwoche-"));
    await mkdir(join(root, "src/server/import"), { recursive: true });
    await writeFile(join(root, "src/server/import/convert-image.ts"), `process.kill(process.pid, "${signal}");`);
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = await toWebp(await picture().png().toBuffer()).catch((reason: unknown) => reason);
    const logged = log.mock.calls.flat().join(" ");
    cwd.mockRestore();
    log.mockRestore();
    await rm(root, { recursive: true });
    return { error, logged };
  }

  test("by SIGKILL took too much time or memory for the picture", async () => {
    const { error, logged } = await endedBy("SIGKILL");
    expect(error).toBeInstanceOf(InvalidImageError);
    expect(logged).toContain("SIGKILL");
  });

  test("by any other signal is a fault of ours", async () => {
    const { error, logged } = await endedBy("SIGTERM");
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(InvalidImageError);
    expect(logged).toContain("SIGTERM");
  });
});

test("converts one at a time and refuses when too many wait", async () => {
  const input = await picture(1000, 1000).jpeg().toBuffer();
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => toWebp(input)));
  expect(results.map(({ status }) => status)).toEqual([...Array(6).fill("fulfilled"), ...Array(4).fill("rejected")]);
});
