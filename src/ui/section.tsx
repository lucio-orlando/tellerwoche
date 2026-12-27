import type { LucideIcon } from "lucide-react";
import { type ReactNode, useId } from "react";
import { Card } from "./card";

type SectionProps = { title: string; text?: string; icon?: LucideIcon; children?: ReactNode };

/** One topic of a page in a card of its own. */
export function Section({ title, text, icon: Icon, children }: SectionProps) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <Card>
        <h2 id={id} className="flex items-center gap-2.5 text-lg max-[22rem]:[hyphenate-limit-chars:8_3_3]">
          {Icon && <Icon className="size-6 max-w-[7.5vw] shrink-0 text-ink" aria-hidden="true" />}
          {title}
        </h2>
        {text && <p className="mt-1 text-muted">{text}</p>}
        {children && <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-5">{children}</div>}
      </Card>
    </section>
  );
}
