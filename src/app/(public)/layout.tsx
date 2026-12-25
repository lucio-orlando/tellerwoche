import type { ReactNode } from "react";
import { LanguageSwitch } from "@/i18n/language-switch";
import { Logo } from "@/ui/logo";
import { TodayPlate } from "./today-plate";

/** A form beside a large plate with today's weekday, or on phones below it. */
export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] wide:grid-cols-2 wide:grid-rows-1">
      <header className="bg-panel pt-safe text-plate wide:relative wide:grid wide:place-items-center">
        <div className="flex items-center justify-between gap-4 px-safe py-5 wide:contents">
          <div className="wide:absolute wide:top-10 wide:left-10">
            <Logo />
          </div>
          <TodayPlate />
        </div>
      </header>
      <div className="flex flex-col px-safe pb-safe">
        <main className="mx-auto w-full max-w-md grow py-8 wide:my-auto wide:grow-0">{children}</main>
        <footer className="py-4">
          <LanguageSwitch />
        </footer>
      </div>
    </div>
  );
}
