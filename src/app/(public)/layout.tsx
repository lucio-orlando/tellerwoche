import type { ReactNode } from "react";
import { APP_NAME } from "@/app-name";
import { LanguageSwitch } from "@/i18n/language-switch";
import { getI18n } from "@/server/i18n";
import { FormMessage } from "@/ui/form-message";
import { TodayPlate } from "./today-plate";

/** A form beside a large plate with today's weekday. On phones, the plate is part of the name above it. */
export default async function PublicLayout({ children }: { children: ReactNode }) {
  const { t } = await getI18n();
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] wide:grid-cols-2 wide:grid-rows-1">
      <header className="flex items-center gap-3 bg-panel pt-safe-3 pr-safe-4 pb-3 pl-safe-4 text-plate wide:grid wide:grid-rows-[1fr_auto_1fr] wide:justify-items-center wide:pt-safe-10 wide:pr-10 wide:pb-safe-10 wide:pl-safe-10">
        <TodayPlate />
        <p className="text-lg font-bold wide:row-start-1 wide:self-start wide:justify-self-start">{APP_NAME}</p>
      </header>
      <div className="flex flex-col pr-safe-4 pb-safe-4 pl-safe-4 wide:pt-safe-0 wide:pl-4">
        <main className="mx-auto w-full max-w-md grow py-8 wide:my-auto wide:grow-0">
          <noscript>
            <div className="mb-5">
              <FormMessage tone="error">{t.login.needsJavaScript}</FormMessage>
            </div>
          </noscript>
          {children}
        </main>
        <footer>
          <LanguageSwitch />
        </footer>
      </div>
    </div>
  );
}
