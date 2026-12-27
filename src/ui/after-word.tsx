import type { ReactNode } from "react";

/** A small icon right after a text. An invisible sign keeps it on the line of the last word. */
export function AfterWord({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap text-muted before:content-['\2060']">{children}</span>;
}

/**
 * The text before none, one or two of these, inside of what is hyphenated. Each counts as two letters of the last word,
 * so three letters could not stay together without a limit of its own, as in "Milchschokola-de". For a long word before
 * it, that limit could leave no place for a hyphen at all.
 */
export function BeforeIcons({ text, count }: { text: string; count: number }) {
  const last = text.lastIndexOf(" ") + 1;
  return (
    <>
      {text.slice(0, last)}
      <span className={LIMITS[count]}>{text.slice(last)}</span>
    </>
  );
}

const LIMITS = ["", "[hyphenate-limit-chars:8_3_5]", "[hyphenate-limit-chars:8_3_7]"];
