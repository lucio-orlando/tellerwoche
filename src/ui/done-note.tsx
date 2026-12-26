"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useEffectEvent } from "react";

const NOTE_MS = 5000;
/** With something to press in it, or more to read. */
const LONG_NOTE_MS = 12_000;
const SHORT_TEXT = 60;

type NoteProps = { text: string; link?: { href: string; label: string }; onEnd: () => void };

/**
 * Says for a moment what has just changed, above the navigation of a phone, or at the top if a note stands
 * there. Whatever it says can be seen on the page as well. Render it always, also without `text`, so that
 * screen readers notice what appears in it. `children` stand below it, and stay as long as they are given.
 */
export function DoneNote({ text, children, ...note }: Omit<NoteProps, "text"> & { text?: string; children?: ReactNode }) {
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-20 grid justify-items-center gap-2 px-4 mb-[env(safe-area-inset-bottom)] group-has-data-note/app:top-0 group-has-data-note/app:z-20 group-has-data-note/app:bottom-auto group-has-data-note/app:pt-safe-3 wide:not-group-has-data-note/app:bottom-6">
      {text && <Note key={text} text={text} {...note} />}
      {children}
    </div>
  );
}

function Note({ text, link, onEnd }: NoteProps) {
  const end = useEffectEvent(onEnd);
  const duration = link || text.length > SHORT_TEXT ? LONG_NOTE_MS : NOTE_MS;
  useEffect(() => {
    const timer = setTimeout(end, duration);
    return () => clearTimeout(timer);
  }, [duration]);
  return (
    <div className="flex max-w-full animate-rise flex-wrap items-center gap-x-4 rounded-control bg-ink px-4 py-1 font-medium text-ground">
      <p className="py-2">{text}</p>
      {link && (
        <Link href={link.href} onClick={onEnd} className="pointer-events-auto flex min-h-11 items-center underline underline-offset-4 outline-ground">
          {link.label}
        </Link>
      )}
    </div>
  );
}
