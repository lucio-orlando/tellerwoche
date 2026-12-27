import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { SettingsLink } from "@/app/(app)/settings-link";

type PageHeaderProps = {
  title: string;
  /** Of the title, if it is not in the language of the app, such as a recipe. */
  lang?: string;
  text?: string;
  /** The page above this one. */
  back?: { href: string; label: string };
  action?: ReactNode;
  /** One of the four places of the navigation, from which the settings can be reached. */
  isPlace?: boolean;
};

/** The name of a place is one word, and stays whole beside the round button however large the text is. */
const PLACE_TITLE = "text-xl @max-[20rem]:text-[min(var(--text-xl),calc((100cqi-52px)/4.7))]";
const TITLE = "text-xl wrap-break-word [hyphenate-limit-chars:12_5_5] @max-[16rem]:text-lg @max-[14rem]:[hyphenate-limit-chars:8_3_3]";

export function PageHeader({ title, lang, text, back, action, isPlace }: PageHeaderProps) {
  return (
    <header className="@container mb-6">
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 grow flex-wrap items-start justify-between gap-x-4 gap-y-3">
          {/* As wide as its longest word at least. What can be done goes below it if there is no room for both. */}
          <div className="max-w-full grow basis-36">
            {back && (
              <Link href={back.href} className="-mt-2 mb-1 inline-flex min-h-11 items-center gap-1 font-semibold text-muted hover:text-ink">
                <ChevronLeft className="-ml-1 size-5" aria-hidden="true" />
                {back.label}
              </Link>
            )}
            <h1 lang={lang} className={isPlace ? PLACE_TITLE : TITLE}>
              {title}
            </h1>
            {text && <p className="mt-1 text-muted first-letter:uppercase">{text}</p>}
          </div>
          {action && <div className="max-w-full">{action}</div>}
        </div>
        {isPlace && <SettingsLink />}
      </div>
    </header>
  );
}
