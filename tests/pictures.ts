import { crc32 } from "node:zlib";
import sharp from "sharp";

const RED = { r: 220, g: 30, b: 30 };
const BLUE = { r: 30, g: 30, b: 220 };

/** Red on the left, blue on the right. */
export function picture(width = 40, height = 20) {
  const half = { create: { width: Math.ceil(width / 2), height, channels: 3 as const, background: BLUE } };
  return sharp({ create: { width, height, channels: 3, background: RED } }).composite([{ input: half, gravity: "east" }]);
}

/** As phones write it: stored lying on its side, with the place where it was taken. */
export const phonePicture = () =>
  picture()
    .withExif({
      IFD0: { Make: "Testphone" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "47/1 22/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "8/1 32/1 0/1" },
    })
    .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><place>Zuhause</place></x:xmpmeta>')
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();

export const animatedPicture = async (format: "webp" | "gif") => {
  const frames = await Promise.all([picture().png().toBuffer(), picture().negate().png().toBuffer()]);
  return sharp(frames, { join: { animated: true } }).toFormat(format, { lossless: format === "webp" }).toBuffer();
};

/** A tiny file that claims to be enormous. */
export async function hugePicture(size: number) {
  const png = await picture().png().toBuffer();
  png.writeUInt32BE(size, 16);
  png.writeUInt32BE(size, 20);
  png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
  return png;
}

/** The colour at a place, as "red", "blue" or "other". */
export async function colourAt(input: Buffer, left: number, top: number) {
  const [r, g, b] = await sharp(input).extract({ left, top, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
  if (r! > 150 && g! < 100 && b! < 100) return "red";
  return b! > 150 && r! < 100 && g! < 100 ? "blue" : "other";
}
