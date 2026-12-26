import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { image } from "@/db/schema/images";
import { env } from "@/env";
import type { MemberCtx } from "../ctx";
import { NotFoundError } from "../errors";
import { idInput } from "../ids";
import { createQueue } from "./queue";

const MAX_MS = 20_000;
/** Of a picture with 1,600 pixels on each side. */
const MAX_RESULT_BYTES = 16 * 1024 * 1024;
/** The exit code by which the program refuses a picture. */
const REFUSED = 3;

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

/** For a picture that nothing refers to, for example because its recipe could not be saved. */
export async function removeImage(ctx: MemberCtx, id: string): Promise<void> {
  const [removed] = await db
    .delete(image)
    .where(and(eq(image.id, idInput.parse(id)), eq(image.householdId, ctx.householdId)))
    .returning({ id: image.id });
  if (!removed) throw new NotFoundError();
  await rm(fileOf(removed.id), { force: true });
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

/** Draws the picture anew, upright and at most 1,600 pixels long, without anything else the file contains. */
export function toWebp(input: Buffer): Promise<Buffer> {
  return inTurn(async () => {
    if (!isKnownFormat(input)) throw new InvalidImageError();
    return convert(input);
  });
}

/**
 * Runs convert-image.ts. It needs none of the app's settings, so it gets none, but they are not safe
 * from it: a picture that takes over sharp could still read them, as both run as the same user.
 */
function convert(input: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // The build copies this file and sharp, see next.config.ts.
    const program = join(process.cwd(), "src/server/import/convert-image.ts");
    const options = {
      env: { NODE_ENV: process.env.NODE_ENV },
      encoding: "buffer",
      timeout: MAX_MS,
      killSignal: "SIGKILL",
      maxBuffer: MAX_RESULT_BYTES,
    } as const;
    const child = execFile(process.execPath, [program], options, (error, result) => {
      if (!error) return resolve(result);
      // Also shows limits of the server that are too low for any picture.
      if (error.signal) console.error("Converting ended by", error.signal, error.killed ? "after a timeout" : "");
      // SIGKILL means that it took too long, or that the system ran out of memory.
      const isPictureToBlame = error.code === REFUSED || error.signal === "SIGKILL";
      reject(isPictureToBlame ? new InvalidImageError() : error);
    });
    // If it ends early, the rest of the picture finds nobody. The reason arrives above.
    child.stdin!.on("error", () => {});
    child.stdin!.end(input);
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
