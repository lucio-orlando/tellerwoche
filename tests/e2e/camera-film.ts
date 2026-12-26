import { writeFile } from "node:fs/promises";
import sharp from "sharp";

// What the camera of a phone sees, held upright, as a film that Chromium takes for its camera.

const WIDTH = 1080;
const HEIGHT = 1920;
/** Chromium plays a film of single pictures at this speed, and starts again at its end. */
const PICTURES_PER_SECOND = 30;

/** The bars of the digits 0 to 9, before the middle of the code. */
const LEFT = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const RIGHT = LEFT.map((bars) => [...bars].map((bar) => (bar === "0" ? "1" : "0")).join(""));
const LEFT_EVEN = RIGHT.map((bars) => [...bars].reverse().join(""));
/** An EAN-13 has no bars for its first digit. It shows in which of the next six are written the other way. */
const EVEN = ["", "2 4 5", "2 3 5", "2 3 4", "1 4 5", "1 2 5", "1 2 3", "1 3 5", "1 3 4", "1 2 4"].map((places, first) =>
  first === 0 ? [] : places.split(" ").map(Number),
);

function barsOf(code: string): string {
  const digits = [...code].map(Number);
  const flipped = digits.length === 13 ? EVEN[digits.shift()!]! : [];
  const half = digits.length / 2;
  const left = digits.slice(0, half).map((digit, i) => (flipped.includes(i) ? LEFT_EVEN : LEFT)[digit]);
  const right = digits.slice(half).map((digit) => RIGHT[digit]);
  return ["101", ...left, "01010", ...right, "101"].join("");
}

export type Scene = {
  seconds: number;
  /** What is in view. Without one, only the kitchen is. */
  code?: string;
  /** The code of a second package, below the first. */
  below?: string;
  /** In degrees. */
  turned?: number;
  /** How far the light of one point spreads, in pixels. */
  blurred?: number;
  /** The width of the thinnest bar, in pixels. */
  bar?: number;
};

function label(code: string, bar: number, y = 0): string {
  const bars = barsOf(code);
  const width = bars.length * bar;
  const height = width * 0.6;
  return `
    <g transform="translate(0 ${y})">
      <rect x="${-width / 2 - 12 * bar}" y="${-height / 2 - 20}" width="${width + 24 * bar}" height="${height + 40}" fill="#f4f1ea"/>
      ${[...bars].map((dark, i) => (dark === "1" ? `<rect x="${-width / 2 + i * bar}" y="${-height / 2}" width="${bar}" height="${height}" fill="#1c1a19"/>` : "")).join("")}
    </g>`;
}

/** One picture of a package in front of a kitchen, moved a little to the side. */
export async function picture(
  { code, below, turned = 0, blurred, bar = 4 }: Omit<Scene, "seconds">,
  shift = 0,
): Promise<Buffer> {
  const labels = below ? label(code!, bar, -180) + label(below, bar, 180) : code ? label(code, bar) : "";
  const image = sharp(
    Buffer.from(`
      <svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
        <rect width="100%" height="100%" fill="#8d9a94"/>
        <rect y="${HEIGHT * 0.6}" width="100%" height="40%" fill="#b89b77"/>
        <g transform="translate(${WIDTH / 2 + shift} ${HEIGHT / 2}) rotate(${turned})">
          ${labels && '<rect x="-400" y="-450" width="800" height="900" fill="#c8452f"/>'}
          ${labels}
        </g>
      </svg>`),
  );
  return (blurred ? image.blur(blurred) : image).jpeg({ quality: 85, chromaSubsampling: "4:2:0" }).toBuffer();
}

export async function writeFilm(file: string, scenes: Scene[]) {
  const film: Buffer[] = [];
  for (const { seconds, ...scene } of scenes) {
    // Nobody holds a package quite still.
    const moments = await Promise.all([0, 6, 2, -5].map((shift) => picture(scene, shift)));
    for (let i = 0; i < seconds * PICTURES_PER_SECOND; i++) film.push(moments[Math.floor(i / 5) % moments.length]!);
  }
  await writeFile(file, film);
}
