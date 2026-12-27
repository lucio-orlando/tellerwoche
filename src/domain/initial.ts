const CHARACTERS = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first character of a name, upper case. It stays whole: an emoji or a letter with an accent can have several parts. */
export function initialOf(name: string): string {
  const [first] = CHARACTERS.segment(name.trim());
  return first?.segment.toUpperCase() ?? "";
}
