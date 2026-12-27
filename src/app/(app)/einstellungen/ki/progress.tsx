"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { isSignedIn } from "@/client/ask-server";
import { useWhileVisible } from "@/client/use-while-visible";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { Meter } from "@/ui/meter";

const LOOK_AGAIN_MS = 2_000;

/** How far the translations are. It looks again until the page shows something else in its place. */
export function Progress({ done, total }: { done: number; total: number }) {
  const { t } = useI18n();
  const router = useRouter();
  const text = useRef<HTMLParagraphElement>(null);
  // The button that had the focus is gone now.
  useEffect(() => {
    if (document.activeElement === document.body) text.current?.focus({ preventScroll: true });
  }, []);
  // Without a connection or a session, an error or the login would take the place of the page.
  useWhileVisible(() => void isSignedIn().then((isIn) => isIn && router.refresh(), () => {}), LOOK_AGAIN_MS);
  return (
    <div className="grid gap-3">
      <p ref={text} tabIndex={-1} className="text-muted outline-none">{fill(t.ai.translate.running, { done: String(done), total: String(total) })}</p>
      <Meter share={total > 0 ? done / total : 0} />
    </div>
  );
}
