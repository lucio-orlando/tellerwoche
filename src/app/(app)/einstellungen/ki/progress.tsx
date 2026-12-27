"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { isSignedIn } from "@/client/ask-server";
import { useWhileVisible } from "@/client/use-while-visible";
import { Meter } from "@/ui/meter";

const LOOK_AGAIN_MS = 2_000;

/** What is missing, how far the translations are, or that they are all there. */
export function Told({ text, isRunning }: { text: string; isRunning: boolean }) {
  const own = useRef<HTMLParagraphElement>(null);
  const wasRunning = useRef(isRunning);
  // The button that had the focus is gone when they start. When they end, whoever cannot see it is told as well.
  useEffect(() => {
    if (wasRunning.current === isRunning) return;
    wasRunning.current = isRunning;
    if (document.activeElement === document.body || document.activeElement === own.current) refocus(own.current);
  }, [isRunning]);
  return <p ref={own} tabIndex={-1} className="text-muted outline-none">{text}</p>;
}

/** A screen reader reads a text once more only if it gets the focus anew. */
function refocus(element: HTMLElement | null) {
  element?.blur();
  element?.focus({ preventScroll: true });
}

/** How far the translations are. It looks again until the page shows something else in its place. */
export function Progress({ done, total }: { done: number; total: number }) {
  const router = useRouter();
  // Without a connection or a session, an error or the login would take the place of the page.
  useWhileVisible(() => void isSignedIn().then((isIn) => isIn && router.refresh(), () => {}), LOOK_AGAIN_MS);
  return <Meter share={total > 0 ? done / total : 0} />;
}
