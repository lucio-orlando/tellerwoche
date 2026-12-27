"use client";

import { type ReactNode, useEffect, useRef } from "react";

/** Takes the focus when it appears, as the button that led here is gone. */
export function FocusedStep({ children }: { children: ReactNode }) {
  const step = useRef<HTMLDivElement>(null);
  useEffect(() => step.current?.focus(), []);
  return (
    <div ref={step} tabIndex={-1} className="flex grow flex-col outline-none">
      {children}
    </div>
  );
}
