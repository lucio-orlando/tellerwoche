import sharp from "sharp";
import { seeded } from "../unit/seeded";

// Drawn dishes seen from above, so that pictures of the app need no photos of anybody.

const [WIDTH, HEIGHT] = [640, 480];
type Point = [x: number, y: number];
type Random = () => number;

/** Places inside a circle, evenly spread. */
function scatter(random: Random, count: number, [cx, cy]: Point, radius: number): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const distance = radius * Math.sqrt((i + 0.5) / count);
    const angle = i * 2.4 + random() * 0.5;
    return [cx + distance * Math.cos(angle), cy + distance * Math.sin(angle)];
  });
}

const pick = <T>(random: Random, from: T[]) => from[Math.floor(random() * from.length)]!;
const circle = ([x, y]: Point, r: number, fill: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const turned = ([x, y]: Point, random: Random, shape: string) =>
  `<g transform="translate(${x} ${y}) rotate(${Math.round(random() * 360)})">${shape}</g>`;

const macaroni = (colour: string, shade: string) =>
  `<path d="M-22 8 A24 24 0 0 1 22 8" fill="none" stroke="${shade}" stroke-width="17" stroke-linecap="round"/>
   <path d="M-22 7 A24 24 0 0 1 22 7" fill="none" stroke="${colour}" stroke-width="12" stroke-linecap="round"/>`;
const chunk = (colour: string, size: number) =>
  `<rect x="${-size}" y="${-size * 0.7}" width="${size * 2}" height="${size * 1.4}" rx="${size * 0.35}" fill="${colour}"/>`;
const leaf = (colour: string, size: number) => `<path d="M0 ${-size} Q${size * 0.8} 0 0 ${size} Q${-size * 0.8} 0 0 ${-size}" fill="${colour}"/>`;
const ring = (colour: string, size: number) => `<circle r="${size}" fill="none" stroke="${colour}" stroke-width="${size * 0.35}"/>`;

type Look = { table: string; food: (random: Random, centre: Point) => string };

const pasta: Look = {
  table: "#7d9bb5",
  food: (random, c) =>
    circle(c, 168, "#f0cf7e") +
    scatter(random, 46, c, 150).map((at) => turned(at, random, macaroni(pick(random, ["#f8e2a0", "#f3d58a"]), "#dcb25a"))).join("") +
    scatter(random, 22, c, 130).map((at) => turned(at, random, ring("#b8702c", 10))).join("") +
    scatter(random, 14, c, 130).map((at) => turned(at, random, leaf("#5c8f43", 9))).join(""),
};
const curry: Look = {
  table: "#b9c7a5",
  food: (random, [x, y]) =>
    circle([x, y], 168, "#e09a35") +
    `<path d="M${x - 168} ${y} A168 168 0 0 1 ${x + 40} ${y - 163} Q${x - 40} ${y} ${x + 10} ${y + 167} A168 168 0 0 1 ${x - 168} ${y}" fill="#fbf7ec"/>` +
    scatter(random, 70, [x - 88, y], 74).map((at) => turned(at, random, leaf("#e6dfca", 8))).join("") +
    scatter(random, 13, [x + 82, y + 4], 78).map((at) => turned(at, random, chunk(pick(random, ["#f6dcae", "#c9562b", "#f3cf94"]), 19))).join("") +
    scatter(random, 11, [x + 70, y], 90).map((at) => turned(at, random, leaf("#4f8a3f", 13))).join(""),
};
const dal: Look = {
  table: "#c98f6b",
  food: (random, c) =>
    circle(c, 168, "#e3852f") +
    scatter(random, 90, c, 155).map((at) => circle(at, 6 + random() * 4, pick(random, ["#ee9d45", "#d6741f", "#f1ab58"]))).join("") +
    `<path d="M${c[0] - 70} ${c[1] - 10} q40 -70 90 -20 t60 50" fill="none" stroke="#fdf6e8" stroke-width="16" stroke-linecap="round"/>` +
    scatter(random, 12, c, 90).map((at) => turned(at, random, leaf("#4b8b45", 15))).join(""),
};
const tart: Look = {
  table: "#8fa9bd",
  food: (random, [x, y]) =>
    circle([x, y], 172, "#c98a45") + circle([x, y], 152, "#f3dc9a") +
    scatter(random, 34, [x, y], 135).map((at) => turned(at, random, ring(pick(random, ["#8db255", "#a9c66f", "#6f9c44"]), 15))).join("") +
    scatter(random, 24, [x, y], 135).map((at) => circle(at, 5 + random() * 6, "#d99a45")).join("") +
    [0, 60, 120].map((angle) => `<path d="M${x - 172} ${y} H${x + 172}" stroke="#a96f31" stroke-width="4" transform="rotate(${angle} ${x} ${y})"/>`).join(""),
};
const oats: Look = {
  table: "#e3c9b4",
  food: (random, c) =>
    circle(c, 168, "#f7efdf") +
    scatter(random, 80, c, 150).map((at) => turned(at, random, leaf(pick(random, ["#e2cda3", "#ead9b8", "#d5bb8b"]), 9))).join("") +
    scatter(random, 17, [c[0] + 30, c[1] - 20], 90).map((at) => circle(at, 14, pick(random, ["#3d4f8f", "#c42f4b", "#4a5da3"]))).join("") +
    scatter(random, 9, [c[0] - 60, c[1] + 60], 60).map((at) => turned(at, random, chunk("#f4e3a7", 15))).join(""),
};
const salmon: Look = {
  table: "#93a8a0",
  food: (random, [x, y]) =>
    circle([x, y], 168, "#fdfcf8") +
    scatter(random, 26, [x - 50, y + 46], 92).map((at) => turned(at, random, chunk(pick(random, ["#e0902f", "#c65b2c", "#5d9142", "#eab64c"]), 16))).join("") +
    `<g transform="translate(${x + 40} ${y - 48}) rotate(-24)"><path d="M-110 0 Q-100 -52 0 -52 Q110 -48 116 0 Q110 44 0 46 Q-100 46 -110 0" fill="#ee8b66"/>` +
    [-60, -20, 20, 60].map((at) => `<path d="M${at} -46 q26 46 0 90" fill="none" stroke="#f8b79b" stroke-width="7"/>`).join("") +
    `</g>${turned([x + 70, y - 60], random, `<circle r="26" fill="#f6dc55"/><circle r="19" fill="#fbeb93"/>`)}` +
    scatter(random, 9, [x + 40, y - 48], 60).map((at) => turned(at, random, leaf("#4f7f3b", 8))).join(""),
};
const stew: Look = {
  table: "#b08d7a",
  food: (random, [x, y]) =>
    circle([x, y], 168, "#fbf4df") +
    scatter(random, 40, [x - 74, y - 10], 78).map((at) => turned(at, random, chunk(pick(random, ["#f5dd95", "#efd27c"]), 13))).join("") +
    circle([x + 66, y + 10], 92, "#8f5a3a") +
    scatter(random, 13, [x + 66, y + 10], 74).map((at) => turned(at, random, chunk(pick(random, ["#5f3623", "#70432b", "#d8c3a0"]), 18))).join("") +
    scatter(random, 8, [x + 50, y], 80).map((at) => turned(at, random, leaf("#5f9146", 9))).join(""),
};
const roast: Look = {
  table: "#9db3c6",
  food: (random, c) =>
    circle(c, 168, "#f8f3e6") +
    scatter(random, 44, c, 145).map((at) => turned(at, random, chunk(pick(random, ["#d2622c", "#e79b3a", "#6d9a48", "#7b3b57", "#e9c069"]), 19))).join("") +
    scatter(random, 15, c, 130).map((at) => turned(at, random, chunk("#ffffff", 11))).join("") +
    scatter(random, 12, c, 135).map((at) => turned(at, random, leaf("#3f7340", 11))).join(""),
};
const soup: Look = {
  table: "#7f93a6",
  food: (random, [x, y]) =>
    circle([x, y], 168, "#ea8f2b") +
    `<path d="M${x - 80} ${y + 10} a80 80 0 1 1 80 80 a52 52 0 1 1 -40 -86" fill="none" stroke="#fbe7c4" stroke-width="13" stroke-linecap="round"/>` +
    scatter(random, 26, [x + 20, y], 105).map((at) => turned(at, random, leaf(pick(random, ["#5c7f3a", "#3f6a37", "#86a65a"]), 9))).join(""),
};

export const DISHES = { pasta, curry, dal, tart, oats, salmon, stew, roast, soup };

/** An enamel plate with this dish, always the same. */
export function drawDish(name: keyof typeof DISHES): Promise<Buffer> {
  const { table, food } = DISHES[name];
  const centre: Point = [WIDTH / 2, HEIGHT / 2];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
    <rect width="${WIDTH}" height="${HEIGHT}" fill="${table}"/>
    <circle cx="${centre[0] + 6}" cy="${centre[1] + 12}" r="222" fill="#14213d" opacity=".18"/>
    ${circle(centre, 220, "#ffffff")}
    <circle cx="${centre[0]}" cy="${centre[1]}" r="215" fill="none" stroke="#1c3f86" stroke-width="10"/>
    <circle cx="${centre[0]}" cy="${centre[1]}" r="176" fill="#eef2f6"/>
    ${food(seeded(name.length * 7 + name.charCodeAt(0)), centre)}
  </svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 80 }).toBuffer();
}
