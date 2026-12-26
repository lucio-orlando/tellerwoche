import { loadImage } from "@/server/import/images";
import { type PictureParams, respondWith } from "../picture-response";

export const GET = (_request: Request, context: PictureParams) => respondWith(loadImage, context);
