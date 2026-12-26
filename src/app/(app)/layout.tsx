import type { ReactNode } from "react";
import { ConfirmationProvider } from "@/forms/confirmation";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getSections } from "@/server/sections";
import { buttonClass } from "@/ui/button";
import { Logo } from "@/ui/logo";
import { Notes } from "@/ui/notes";
import { ShoppingProvider } from "./einkauf/shopping-provider";
import { TroubleNote } from "./einkauf/trouble-note";
import { LoginNotices } from "./login-notices";
import { Navigation } from "./navigation";
import { ScanNote } from "./scannen/scan-note";
import { ScanProvider } from "./scannen/scan-provider";
import { SectionsProvider } from "./sections";
import { StockNote } from "./vorrat/stock-note";
import { StockProvider } from "./vorrat/stock-provider";

export default async function AppLayout({ children }: { children: ReactNode }) {
  // Sends visitors to the login before any of the app appears. Every page still checks for itself.
  const ctx = await requireMember();
  const { t } = await getI18n();
  return (
    <ShoppingProvider key={ctx.personId} personId={ctx.personId}>
      <StockProvider key={ctx.personId} personId={ctx.personId}>
        <ScanProvider key={ctx.personId} personId={ctx.personId}>
          {/* Isolated, so that dialogs beside it lie above everything in it. */}
          <div className="isolate flex min-h-dvh flex-col wide:flex-row">
            {/* For keyboards: it appears with the focus and passes the navigation. */}
            <div className="fixed inset-x-0 top-0 z-20 grid justify-center pt-safe-2 not-focus-within:sr-only">
              <a href="#content" className={buttonClass()}>
                {t.actions.skipToContent}
              </a>
            </div>
            <header className="sticky bottom-0 z-10 order-last border-t-2 border-rim bg-surface pr-safe-0 pb-safe-0 pl-safe-0 wide:top-0 wide:order-first wide:h-dvh wide:border-t-0 wide:border-r-2 wide:pt-safe-0 wide:pr-0">
              <Notes>
                <StockNote />
                <TroubleNote />
                <ScanNote />
              </Notes>
              <div className="wide:w-60 wide:p-4">
                <div className="hidden px-3 pt-2 pb-8 text-enamel wide:block">
                  <Logo />
                </div>
                <Navigation />
              </div>
            </header>
            <main
              id="content"
              tabIndex={-1}
              className="mx-auto w-full max-w-5xl grow has-data-week:max-w-[100rem] pt-safe-6 pr-safe-4 pb-[calc(1.5rem+var(--notes,0px))] pl-safe-4 outline-none wide:pt-safe-10 wide:pr-safe-10 wide:pb-[calc(2.5rem+var(--notes,0px))] wide:pl-10 wide:has-data-week:pr-safe-6 wide:has-data-week:pl-6"
            >
              <ConfirmationProvider>
                <LoginNotices ctx={ctx} />
                <SectionsProvider sections={await getSections(ctx)}>{children}</SectionsProvider>
              </ConfirmationProvider>
            </main>
          </div>
        </ScanProvider>
      </StockProvider>
    </ShoppingProvider>
  );
}
