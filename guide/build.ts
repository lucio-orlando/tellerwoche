// Writes the guide to dist/guide, as a folder that any web server can show:
//   npm run guide
import { copyFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { CHAPTERS, colours, makePages } from "./pages";
import { placesOf } from "./places";
import { drawDish } from "../tests/e2e/dishes";

const FOLDER = "dist/guide";

await rm(FOLDER, { recursive: true, force: true });
await mkdir(join(FOLDER, "plates"), { recursive: true });
const pages = makePages();
for (const [file, html] of pages) await writeFile(join(FOLDER, file), html);
await writeFile(join(FOLDER, "places.json"), JSON.stringify(placesOf(pages)));
await writeFile(join(FOLDER, "style.css"), colours() + (await readFile("guide/style.css", "utf8")));
for (const file of ["guide.js", "search.js", "find.js", "gabarito.woff2", "gabarito-license.txt"]) await copyFile(join("guide", file), join(FOLDER, file));
await copyFile("src/app/icon.svg", join(FOLDER, "icon.svg"));
await copyFile("public/icons/preview.png", join(FOLDER, "share.png"));
await cp("docs/images", join(FOLDER, "images"), { recursive: true });
for (const { dish } of CHAPTERS) {
  await sharp(await drawDish(dish)).resize(420, 420, { fit: "cover" }).webp({ quality: 80 }).toFile(join(FOLDER, "plates", `${dish}.webp`));
}
console.log(`The guide is in ${FOLDER}. To look at it: python3 -m http.server --bind 127.0.0.1 --directory ${FOLDER}`);
