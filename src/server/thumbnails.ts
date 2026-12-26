import sharp from "sharp";
import type { MemberCtx } from "./ctx";
import { loadImage } from "./import/images";

/** Sharp enough for a small picture on a phone, and a tenth of the size of the full one. */
const SIDE = 320;

/** A picture for lists. Browsers keep it, so it is made only once for each of them. */
export async function loadThumbnail(ctx: MemberCtx, id: string): Promise<Buffer<ArrayBuffer>> {
  const picture = await loadImage(ctx, id);
  const small = await sharp(picture).resize(SIDE, SIDE, { fit: "outside", withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
  return Buffer.from(small);
}
