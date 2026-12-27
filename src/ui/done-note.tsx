"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useEffectEvent } from "react";
import { createPortal } from "react-dom";
import { NOTE, useDonePlaces } from "./notes";

const NOTE_MS = 5000;
/** With something to press in it, or more to read. */
const LONG_NOTE_MS = 12_000;
const SHORT_TEXT = 60;

type NoteProps = { text: string; link?: { href: string; label: string }; onEnd: () => void };

/**
 * Says for a moment what has just changed, above all other notes. Whatever it says can be seen on the page as
 * well. `children` stand below it, and stay as long as they are given.
 */
export function DoneNote({ text, children, ...note }: Omit<NoteProps, "text"> & { text?: string; children?: ReactNode }) {
  const { done, offer } = useDonePlaces();
  return (
    <>
      {text && done && createPortal(<Note key={text} text={text} {...note} />, done)}
      {offer && createPortal(children, offer)}
    </>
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
    <div className={`${NOTE} flex max-w-full flex-wrap items-center gap-x-4 bg-ink px-4 py-1 font-medium text-ground ring-3 ring-ground @max-[15rem]:px-3 @max-[15rem]:text-tag`}>
      <p className="py-2">{text}</p>
      {link && (
        <Link href={link.href} onClick={onEnd} className="flex min-h-11 items-center underline underline-offset-4 outline-ground">
          {link.label}
        </Link>
      )}
    </div>
  );
}
