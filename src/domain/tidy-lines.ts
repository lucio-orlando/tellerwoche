/** The lines of a text that is no HTML, for example because somebody typed it. "<" means nothing in it. */
export const tidyLines = (text: string) =>
  text
    // Control characters, which the database refuses, soft hyphens, and marks that change the direction of writing.
    .replace(/[\0-\x08\x0e-\x1f\x7f-\x9f\xad\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069]/g, "")
    .split(/[\r\n]/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
