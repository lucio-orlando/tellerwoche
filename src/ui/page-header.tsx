import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

type PageHeaderProps = {
  title: string;
  text?: string;
  /** The page above this one. */
  back?: { href: string; label: string };
  action?: ReactNode;
};

export function PageHeader({ title, text, back, action }: PageHeaderProps) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 grow basis-48">
        {back && (
          <Link href={back.href} className="-mt-2 mb-1 inline-flex min-h-11 items-center gap-1 font-medium text-enamel">
            <ChevronLeft className="-ml-1 size-5" aria-hidden="true" />
            {back.label}
          </Link>
        )}
        <h1 className="text-xl">{title}</h1>
        {text && <p className="mt-1 text-muted first-letter:uppercase">{text}</p>}
      </div>
      {action}
    </header>
  );
}
