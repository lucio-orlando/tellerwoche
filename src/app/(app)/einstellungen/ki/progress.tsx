"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { isSignedIn } from "@/client/ask-server";
import { useWhileVisible } from "@/client/use-while-visible";
import { Meter } from "@/ui/meter";

const LOOK_AGAIN_MS = 2_000;

/** What is missing, how far the translations are, or that they are all there. */
export function Told({ text, isRunning }: { text: string; isRunning: boolean }) {
  const own = useRef<HTMLParagraphElement>(null);
  const last = useRef(text);
  // The button that had the focus is gone once nothing is missing any more, or once it is on its way.
  useEffect(() => {
    if (last.current === text) return;
    last.current = text;
    if (document.activeElement === document.body) own.current?.focus({ preventScroll: true });
  }, [text]);
  const [wasRunning, setWasRunning] = useState(isRunning);
  const [hasEnded, setHasEnded] = useState(false);
  if (wasRunning !== isRunning) {
    setWasRunning(isRunning);
    setHasEnded(wasRunning);
  }
  return (
    <div>
      <p ref={own} tabIndex={-1} className="text-muted outline-none">{text}</p>
      {/* Only the end is announced: every step on the way would be too much. */}
      <p role="status" className="sr-only">{hasEnded && text}</p>
    </div>
  );
}

/** How far the translations are. It looks again until the page shows something else in its place. */
export function Progress({ done, total }: { done: number; total: number }) {
  const router = useRouter();
  // Without a connection or a session, an error or the login would take the place of the page.
  useWhileVisible(() => void isSignedIn().then((isIn) => isIn && router.refresh(), () => {}), LOOK_AGAIN_MS);
  return <Meter share={total > 0 ? done / total : 0} />;
}
