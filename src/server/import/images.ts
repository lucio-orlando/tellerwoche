import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/db/client";
import { image } from "@/db/schema/images";
import { env } from "@/env";
import type { MemberCtx } from "../ctx";
import { NotFoundError } from "../errors";
import { idInput } from "../ids";
import { createQueue } from "./queue";

const LONGEST_SIDE = 1600;
/** More than any phone's usual picture. Unpacked, this many need up to 160 MB. */
const MAX_PIXELS = 40_000_000;
const MAX_SECONDS = 15;

/** Pictures need much memory while they are converted, and those that wait keep their file in memory. */
const inTurn = createQueue({ atOnce: 1, waiting: 5 });

/** Not a picture, a broken one, or one of a kind or size that we do not open. */
export class InvalidImageError extends Error {
  constructor() {
    super("Not a usable picture");
  }
}

/** Keeps a picture for the household and returns its ID, under which /bilder/[id] shows it. */
export async function saveImage(ctx: MemberCtx, input: Buffer): Promise<string> {
  const converted = await toWebp(input);
  const id = randomUUID();
  await mkdir(folder(), { recursive: true });
  try {
    await writeFile(fileOf(id), converted);
    await db.insert(image).values({ id, householdId: ctx.householdId });
  } catch (error) {
    await rm(fileOf(id), { force: true });
    throw error;
  }
  return id;
}

/** The picture as WebP. */
export async function loadImage(ctx: MemberCtx, id: string): Promise<Buffer<ArrayBuffer>> {
  const [found] = await db
    .select({ id: image.id })
    .from(image)
    .where(and(eq(image.id, idInput.parse(id)), eq(image.householdId, ctx.householdId)));
  if (!found) throw new NotFoundError();
  try {
    return await readFile(fileOf(found.id));
  } catch (error) {
    // For example after restoring the database without the files.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new NotFoundError();
    throw error;
  }
}

/** Draws the picture anew, upright. Nothing else of the file is kept, such as the place where it was taken. */
export function toWebp(input: Buffer): Promise<Buffer> {
  return inTurn(async () => {
    if (!isKnownFormat(input)) throw new InvalidImageError();
    try {
      return await sharp(input, { limitInputPixels: MAX_PIXELS, failOn: "error" })
        .timeout({ seconds: MAX_SECONDS })
        .autoOrient()
        .resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
    } catch {
      throw new InvalidImageError();
    }
  });
}

/**
 * JPEG, PNG, WebP or AVIF, by the first bytes, as names and types on the web are often wrong. Checked
 * before sharp sees the file, which would otherwise also open SVG and other formats with more risks.
 */
function isKnownFormat(input: Buffer): boolean {
  const start = input.toString("latin1", 0, 12);
  return (
    start.startsWith("\xff\xd8\xff") ||
    start.startsWith("\x89PNG\r\n\x1a\n") ||
    /^RIFF[^]{4}WEBP$/.test(start) ||
    /^[^]{4}ftypavi[fs]$/.test(start)
  );
}

const folder = () => join(env.DATA_DIR, "images");
const fileOf = (id: string) => join(folder(), `${id}.webp`);
