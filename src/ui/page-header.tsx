import type { ReactNode } from "react";

export function PageHeader({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 grow basis-48">
        <h1 className="text-xl">{title}</h1>
        {text && <p className="mt-1 text-muted first-letter:uppercase">{text}</p>}
      </div>
      {action}
    </header>
  );
}
