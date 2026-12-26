import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { GET } from "@/app/bilder/[id]/route";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import type { MemberCtx } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import { InvalidImageError, loadImage, removeImage, saveImage } from "@/server/import/images";
import { loadThumbnail } from "@/server/thumbnails";
import { phonePicture, picture } from "../pictures";
import { countRows, emptyDatabase, setupAdmin, startDatabase } from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));

let database: Awaited<ReturnType<typeof startDatabase>>;
let dataDir: string;
let browser: Browser;
let anna: MemberCtx;

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "images-"));
  database = await startDatabase({ DATA_DIR: dataDir });
});
afterAll(async () => {
  await database.stop();
  await rm(dataDir, { recursive: true });
});
beforeEach(async () => {
  await rm(join(dataDir, "images"), { recursive: true, force: true });
  await emptyDatabase();
  browser = new Browser();
  anna = await setupAdmin(browser);
});

const files = () => readdir(join(dataDir, "images")).catch(() => []);
const open = (id: string, by = browser) =>
  by.run(() => GET(new Request(`http://localhost:3000/bilder/${id}`), { params: Promise.resolve({ id }) }));

async function moveToAnotherHousehold() {
  const [other] = await db.insert(household).values({ name: "Andere" }).returning();
  await db.update(person).set({ householdId: other!.id }).where(eq(person.id, anna.personId));
}

test("a saved picture is shown to its household", async () => {
  const id = await saveImage(anna, await phonePicture());
  expect(await files()).toEqual([`${id}.webp`]);

  const response = await open(id);
  expect(response.status).toBe(200);
  expect(Object.fromEntries(response.headers)).toMatchObject({
    "content-type": "image/webp",
    "x-content-type-options": "nosniff",
    "cache-control": "private, max-age=31536000, immutable",
  });
  const body = Buffer.from(await response.arrayBuffer());
  expect(await sharp(body).metadata()).toMatchObject({ format: "webp", width: 20, height: 40 });
  expect((await open(id.toUpperCase())).status).toBe(200);
});

test("each picture has an ID of its own", async () => {
  const input = await picture().png().toBuffer();
  expect(await saveImage(anna, input)).not.toBe(await saveImage(anna, input));
});

test("a removed picture leaves nothing behind, and only its household can remove it", async () => {
  const id = await saveImage(anna, await picture().png().toBuffer());
  await expect(removeImage({ ...anna, householdId: anna.personId }, id)).rejects.toThrow(NotFoundError);
  expect(await files()).toEqual([`${id}.webp`]);
  await removeImage(anna, id);
  expect([await countRows("image"), await files()]).toEqual([0, []]);
  await expect(removeImage(anna, id)).rejects.toThrow(NotFoundError);
});

test("another household does not find it", async () => {
  const id = await saveImage(anna, await picture().png().toBuffer());
  await moveToAnotherHousehold();
  const response = await open(id);
  expect(response.status).toBe(404);
  expect(await response.text()).toBe("");
  expect(response.headers.get("cache-control")).toBe("no-store");
  await expect(loadImage(await browser.member(), id)).rejects.toThrow(NotFoundError);
});

test("lists get a small picture, and only of their own household", async () => {
  const id = await saveImage(anna, await picture(1600, 1200).png().toBuffer());
  const small = await sharp(await loadThumbnail(anna, id)).metadata();
  expect(small).toMatchObject({ format: "webp", width: 427, height: 320 });
  await expect(loadThumbnail({ ...anna, householdId: crypto.randomUUID() }, id)).rejects.toThrow(NotFoundError);
});

test("strangers do not learn whether it exists", async () => {
  const id = await saveImage(anna, await picture().png().toBuffer());
  const stranger = new Browser();
  expect((await open(id, stranger)).status).toBe(404);
  expect((await open(crypto.randomUUID(), stranger)).status).toBe(404);
});

test.each(["00000000-0000-4000-8000-000000000000", "1", "../../etc/passwd", "%00", ""])("there is no picture %j", async (id) => {
  expect((await open(id)).status).toBe(404);
});

test("a picture whose file is lost is not found", async () => {
  const id = await saveImage(anna, await picture().png().toBuffer());
  await rm(join(dataDir, "images", `${id}.webp`));
  expect((await open(id)).status).toBe(404);
});

test("nothing is kept of a file that is no picture", async () => {
  await expect(saveImage(anna, Buffer.from("<svg/>"))).rejects.toThrow(InvalidImageError);
  expect(await files()).toEqual([]);
  expect(await countRows("image")).toBe(0);
});

test("no file stays behind if it cannot be recorded", async () => {
  const nobody = { ...anna, householdId: crypto.randomUUID() };
  await expect(saveImage(nobody, await picture().png().toBuffer())).rejects.toThrow(/foreign key/);
  expect(await files()).toEqual([]);
});
