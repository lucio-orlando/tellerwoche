/** Where browsers look for the meta tag, too. */
const META_BYTES = 1024;

/**
 * Turns the bytes of a page into text. What is valid UTF-8 is UTF-8, as other text with umlauts
 * practically never is. Only then the header counts, then the meta tag. Old pages with neither are
 * in Windows-1252, which includes ISO-8859-1.
 */
export function decodeHtml(body: Buffer, contentType: string): string {
  return (
    decode(body, "utf-8", { fatal: true }) ??
    decode(body, charsetIn(contentType)) ??
    decode(body, charsetIn(metaTagsIn(body.toString("latin1", 0, META_BYTES)))) ??
    new TextDecoder("windows-1252").decode(body)
  );
}

function decode(body: Buffer, charset: string | undefined, options?: TextDecoderOptions): string | undefined {
  if (!charset) return undefined;
  try {
    return new TextDecoder(charset, options).decode(body);
  } catch {
    // Not in this charset, or there is none of this name.
    return undefined;
  }
}

const charsetIn = (text: string) => /charset\s{0,9}=\s{0,9}["']?([\w:.-]+)/i.exec(text)?.[1];

const metaTagsIn = (html: string) => (html.match(/<meta[^>]+/gi) ?? []).join();
