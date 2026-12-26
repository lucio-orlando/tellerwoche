import { loadThumbnail } from "@/server/thumbnails";
import { type PictureParams, respondWith } from "../../picture-response";

/** The same picture for lists. */
export const GET = (_request: Request, context: PictureParams) => respondWith(loadThumbnail, context);
