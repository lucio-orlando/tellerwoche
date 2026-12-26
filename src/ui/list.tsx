import { ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

/** Rows in one card, divided by lines. */
export function List({ children }: { children: ReactNode }) {
  return (
    <ul className="divide-y-2 divide-line overflow-hidden rounded-field border-2 border-line bg-ground">{children}</ul>
  );
}

type RowProps = {
  title: string;
  text?: string;
  icon?: LucideIcon;
  /** Something is wrong, which the icon has to say as well. */
  isWarning?: boolean;
  /** Makes the whole row a link. */
  href?: string;
  /** What can be done with a row that is not a link. */
  action?: ReactNode;
};

export function ListRow({ title, text, icon: Icon, isWarning, href, action }: RowProps) {
  const row = "flex min-h-16 items-center gap-4 @max-[12rem]:gap-2 px-4 py-3 wide:px-5";
  const content = (
    <>
      {Icon && <Icon className={`size-5 shrink-0 @max-[12rem]:hidden ${isWarning ? "text-danger" : "text-ink"}`} aria-hidden="true" />}
      <span className="min-w-0 grow hyphens-auto">
        <span className="block font-semibold">{title}</span>
        {text && <span className={`block text-sm ${isWarning ? "text-danger" : "text-muted"}`}>{text}</span>}
      </span>
    </>
  );
  return (
    // With large text on a small phone, the words get the room of the icon.
    <li className="@container">
      {href ? (
        <Link href={href} className={`${row} -outline-offset-4 hover:bg-quiet`}>
          {content}
          <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />
        </Link>
      ) : (
        <div className={row}>
          {content}
          {action}
        </div>
      )}
    </li>
  );
}
