import type { ReactNode } from "react";

/** A small icon right after a text. An invisible sign keeps it on the line of the last word. */
export function AfterWord({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap text-muted before:content-['\2060']">{children}</span>;
}

/**
 * For the text before none, one or two of these, if it is hyphenated. Each counts as two letters of the last word, so
 * three letters could not stay together without it, as in "Milchschokola-de".
 */
export const HYPHENS_BEFORE = ["hyphens-auto", "hyphens-auto [hyphenate-limit-chars:8_3_5]", "hyphens-auto [hyphenate-limit-chars:8_3_7]"] as const;
