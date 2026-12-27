import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

/** Like `ListRow`, for what opens above the page and not on one of its own. */
export function OpenRow({ title, text, onOpen }: { title: string; text: ReactNode; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left -outline-offset-4 hover:bg-quiet wide:px-5"
      >
        <span className="min-w-0 grow hyphens-auto">
          <span className="block text-row font-semibold">{title}</span>
          <span className="block text-sm text-muted">{text}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />
      </button>
    </li>
  );
}
