const CHARACTERS = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first character of a name, upper case. It stays whole: an emoji or a letter with an accent can have several parts. */
export function initialOf(name: string): string {
  // Upper case comes first, as it can turn one letter into two.
  const [first] = CHARACTERS.segment(name.trim().toUpperCase());
  return first?.segment ?? "";
}
