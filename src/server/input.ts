import { z } from "zod";
import { tidyLines } from "@/domain/tidy-lines";
import { idInput } from "./ids";

// Rules for input that recipes and planned meals have in common.

/** What people type is plain text in one line, whatever signs it contains. */
export const oneLine = (max: number) =>
  z.string().transform((text) => tidyLines(text).join(" ")).pipe(z.string().min(1).max(max));

/** What somebody looks for. The database refuses the character NUL, which nobody can type. */
export const searchText = z.string().max(200).regex(/^[^\0]*$/);

/** A change has to say which version it is based on, or it could undo somebody else's. */
export const existing = z.object({ id: idInput, version: z.int().positive() });
/** Something new, or a change. */
export const versioned = z.union([z.object({ id: z.undefined().optional() }), existing]);
