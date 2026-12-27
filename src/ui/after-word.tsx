import type { ReactNode } from "react";

// Small icons after a text stay on the line of its last word: the text keeps their room free at its end, and they are
// pulled into it. An invisible sign between the two would do as well, but with one, some browsers, such as Chrome on
// Linux, no longer know the word, and tear it without a hyphen.

type Icons = { /** Each is as wide as size-5.5, with the space before it. */ count: 0 | 1 | 2; children: ReactNode };

export function BeforeIcons({ count, children }: Icons) {
  return <span className={ROOM[count]}>{children}</span>;
}

export function AfterWord({ count, children }: Icons) {
  return <span className={`whitespace-nowrap text-muted ${PULL[count]}`}>{children}</span>;
}

const ROOM = ["", "pr-5.5", "pr-11"];
const PULL = ["", "-ml-5.5", "-ml-11"];
