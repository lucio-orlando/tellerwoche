import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

/** What somebody should know before going on. */
export function Hint({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="flex gap-2 font-medium">
      <CircleAlert className="mt-0.5 size-5 shrink-0" strokeWidth={2.25} aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}
