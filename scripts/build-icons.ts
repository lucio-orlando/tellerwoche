// Draws the icons of the installed app and of old browsers, and the picture for shared links. The results are part of the repository:
//   npm run icons:build
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

/** The plate on a white ground. `plate` is its part of the width, and `corner` that of the rounded corners. */
async function drawIcon(size: number, { plate, corner = 0 }: { plate: number; corner?: number }) {
  const ground = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${size * corner}" fill="#ffffff"/></svg>`;
  const width = Math.round((size * plate) / 2) * 2;
  return sharp(Buffer.from(ground)).composite([{ input: await drawSvg("scripts/icons/plate.svg", width) }]).png({ compressionLevel: 9 });
}

const drawSvg = async (file: string, size: number) => sharp(await readFile(file), { density: (72 * size) / 32 }).resize(size, size).png().toBuffer();

/** An .ico file that holds PNG pictures: a header, an entry of 16 bytes for each, and then the pictures. */
function toIco(pictures: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * pictures.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pictures.length, 4);
  let offset = header.length;
  for (const [index, { size, png }] of pictures.entries()) {
    const entry = 6 + 16 * index;
    header.writeUInt8(size, entry);
    header.writeUInt8(size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  }
  return Buffer.concat([header, ...pictures.map(({ png }) => png)]);
}

for (const size of [192, 512]) await (await drawIcon(size, { plate: 0.78, corner: 0.22 })).toFile(`public/icons/icon-${size}.png`);
// Android may cut it to any shape within a circle of 80 % of the width.
await (await drawIcon(512, { plate: 0.68 })).toFile("public/icons/maskable-512.png");
// iOS rounds the corners itself, and shows what is transparent in black.
await (await drawIcon(180, { plate: 0.76 })).removeAlpha().toFile("src/app/apple-icon.png");
// What a chat shows beside a link. Some cut it to a square, so everything is in the middle.
const wide = { width: 1200, height: 630, channels: 3 as const, background: "#ffffff" };
await sharp({ create: wide }).composite([{ input: await drawSvg("scripts/icons/plate.svg", 440) }]).png({ compressionLevel: 9, palette: true }).toFile("public/icons/preview.png");
const small = await Promise.all([16, 32, 48].map(async (size) => ({ size, png: await drawSvg("src/app/icon.svg", size) })));
await writeFile("src/app/favicon.ico", toIco(small));
