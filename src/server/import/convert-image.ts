// A program of its own, which images.ts starts for every picture: file in, WebP out. Unpacked
// pictures fill hundreds of megabytes, and much of that would stay with the app for good. If one
// crashes sharp, the app keeps running. This is no protection against a picture that takes over
// sharp: this program runs as the same user, who can read the app's settings and all pictures.
// Node.js runs this file as it is, without the bundler, so it can import nothing of the app.
import { writeFileSync } from "node:fs";
import { buffer } from "node:stream/consumers";
import sharp, { type Metadata } from "sharp";

const LONGEST_SIDE = 1600;
/** Tells images.ts that the picture is to blame, not the program. */
const REFUSED = 3;

/**
 * A few bytes can unpack to hundreds of megabytes. How many depends less on the size of the picture
 * than on whether its kind can be read line by line. At these limits, this program was measured to
 * need up to 250 MB on Linux and 330 on macOS. An AVIF with 40 megapixels needed 980.
 */
function maxMegapixels({ format, depth, hasAlpha, isProgressive }: Metadata): number {
  const isDeep = depth !== "uchar";
  switch (format) {
    case "jpeg":
      // Phones write up to 48, and never progressive ones.
      return isProgressive ? 16 : 50;
    case "png":
      if (isDeep) return 8;
      return isProgressive ? 16 : 25;
    case "webp":
      return 25;
    default:
      // AVIF. 4K has 8.3.
      if (isDeep) return 4;
      return hasAlpha ? 6 : 8.5;
  }
}

/** Null if it is broken or too large. Nothing but the picture is kept, not even where it was taken. */
async function convert(input: Buffer): Promise<Buffer | null> {
  try {
    // Reads only the start of the file.
    const metadata = await sharp(input).metadata();
    if (metadata.width * metadata.height > maxMegapixels(metadata) * 1_000_000) return null;
    return await sharp(input, { failOn: "error" })
      .autoOrient()
      .resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    return null;
  }
}

try {
  // If memory runs out after all, Linux ends this program first, not the app or the database.
  writeFileSync("/proc/self/oom_score_adj", "1000");
} catch {
  // Other systems have no such file.
}
const converted = await convert(await buffer(process.stdin));
if (converted) process.stdout.write(converted);
else process.exitCode = REFUSED;
