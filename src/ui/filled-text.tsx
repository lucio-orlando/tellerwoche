import type { ReactNode } from "react";

type FilledTextProps = {
  text: string;
  /** Of the placeholder, such as "count" for {count}. */
  name: string;
  children: ReactNode;
};

/** A text of which one part has a look or a language of its own. */
export function FilledText({ text, name, children }: FilledTextProps) {
  const [before, after] = text.split(`{${name}}`);
  return (
    <>
      {before}
      {children}
      {after}
    </>
  );
}
