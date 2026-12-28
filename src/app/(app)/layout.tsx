import type { ReactNode } from "react";
import { ConfirmationProvider } from "@/forms/confirmation";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { listPeople } from "@/server/people";
import { getSections } from "@/server/sections";
import { buttonClass } from "@/ui/button";
import { Logo } from "@/ui/logo";
import { Notes } from "@/ui/notes";
import { SettingsLink, SettingsLinkProvider } from "@/ui/settings-link";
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
  const [{ t }, people, sections] = await Promise.all([getI18n(), listPeople(ctx), getSections(ctx)]);
  const name = people.find(({ id }) => id === ctx.personId)?.name ?? "";
  return (
    <ShoppingProvider key={ctx.personId} personId={ctx.personId}>
      <StockProvider key={ctx.personId} personId={ctx.personId}>
        <ScanProvider key={ctx.personId} personId={ctx.personId}>
          <SettingsLinkProvider name={name}>
            {/* Isolated, so that dialogs beside it lie above everything in it. */}
            <div className="isolate flex min-h-dvh flex-col">
              {/* For keyboards: it appears with the focus and passes the navigation. */}
              <div className="fixed inset-x-0 top-0 z-20 grid justify-center pt-safe-2 not-focus-within:sr-only">
                <a href="#content" className={buttonClass()}>
                  {t.actions.skipToContent}
                </a>
              </div>
              {/* Along the bottom of a phone, and at the top of wide screens. It is as high as `--navigation` in globals.css says,
                  on which everything counts that stays in sight above or below it. */}
              <header data-navigation="" className="sticky bottom-0 z-10 order-last bg-ground pr-safe-0 pb-safe-0 pl-safe-0 wide:top-0 wide:bottom-auto wide:order-first wide:pt-safe-0 wide:pr-safe-7 wide:pb-0 wide:pl-safe-7">
                <Notes>
                  <StockNote />
                  <TroubleNote />
                  <ScanNote />
                </Notes>
                {/* Always in sight, so the page does not have to move for what gets the focus in it. */}
                <div className="**:scroll-my-[100dvh] wide:flex wide:h-(--navigation) wide:items-center">
                  {/* The bar holds the week as well from 64rem on, and in French that takes all the room until 80rem. */}
                  <div className="hidden pr-8.5 wide:flex week:max-[80rem]:pr-4">
                    <Logo />
                  </div>
                  <Navigation />
                  <div className="ml-auto">
                    <SettingsLink isInBar />
                  </div>
                </div>
              </header>
              {/* On a phone, a form at the end of its page reaches down to the navigation, see `isPage` of `FormBody`. */}
              <main
                id="content"
                tabIndex={-1}
                className="w-full max-w-[85rem] grow flex-col has-data-week:max-w-none max-wide:has-[[data-page-form]:last-child]:flex max-wide:has-[[data-page-form]:last-child]:pb-[var(--notes,0px)] pt-(--edge-top) pr-(--edge-right) pb-[calc(var(--edge-bottom)+var(--notes,0px))] pl-(--edge-left) outline-none"
              >
                <ConfirmationProvider>
                  <LoginNotices ctx={ctx} />
                  <SectionsProvider sections={sections}>{children}</SectionsProvider>
                </ConfirmationProvider>
              </main>
            </div>
          </SettingsLinkProvider>
        </ScanProvider>
      </StockProvider>
    </ShoppingProvider>
  );
}
