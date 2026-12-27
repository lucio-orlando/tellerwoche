import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { ActionBar } from "@/ui/action-bar";
import { buttonClass } from "@/ui/button";
import { iconButtonClass } from "@/ui/icon-button";
import { PageHeader } from "@/ui/page-header";
import type { WayOn } from "./use-way-on";

type DoneProps = {
  wayOn: WayOn;
  /** Something else on the page comes first. */
  isQuiet: boolean;
};

/** The way back and the name of the page. On a phone they lie on the camera, which begins at the very top. */
export function ScanHeader({ wayOn, isQuiet }: DoneProps) {
  const { t } = useI18n();
  const { href, label, onNavigate } = wayOn;
  return (
    <>
      <div className="max-wide:hidden">
        <PageHeader title={t.scan.title} back={wayOn} action={<Done wayOn={wayOn} isQuiet={isQuiet} />} />
      </div>
      {/* Beyond the padding of the page, like the camera. The light of the camera lies below its right end, and has to get the taps. */}
      <header
        data-dark
        className="absolute inset-x-0 top-0 z-1 -mx-edge pointer-events-none flex flex-wrap items-center gap-2 pt-safe-3 pr-safe-3 pl-safe-3 text-ink *:[a]:pointer-events-auto wide:hidden"
      >
        <Link href={href} onNavigate={onNavigate} aria-label={label} className={iconButtonClass("filled")}>
          <ChevronLeft className="size-5.5" aria-hidden="true" />
        </Link>
        {/* In the middle between the way back and the light. With large text on a small phone, it goes below them. */}
        <div className="flex grow basis-0 justify-center @max-[9rem]:order-last @max-[9rem]:basis-full">
          <h1 className="rounded-full bg-ground px-[min(0.875rem,3.5vw)] py-2 text-[min(1.25rem,6.5vw)] leading-tight whitespace-nowrap">{t.scan.title}</h1>
        </div>
        <div className="size-11" />
      </header>
    </>
  );
}

/** On a phone, in sight right above the navigation. Where it has no room to stay there, the way back at the top does. */
export function DoneBar(props: DoneProps) {
  return (
    <div className="hidden max-wide:@min-[18rem]:screen-high:contents">
      <ActionBar>
        <Done {...props} />
      </ActionBar>
    </div>
  );
}

/** Every scan is saved already, so this only leads on. */
function Done({ wayOn: { href, onNavigate }, isQuiet }: DoneProps) {
  const { t } = useI18n();
  return (
    <Link href={href} onNavigate={onNavigate} className={buttonClass(isQuiet ? "secondary" : "primary")}>
      {t.scan.done}
    </Link>
  );
}
