import type { ReactNode } from "react";
import { requireMember } from "@/server/ctx";
import { Logo } from "@/ui/logo";
import { Navigation } from "./navigation";

export default async function AppLayout({ children }: { children: ReactNode }) {
  // Sends visitors to the login before any of the app appears. Every page still checks for itself.
  await requireMember();
  return (
    <div className="flex min-h-dvh flex-col wide:flex-row">
      <header className="sticky bottom-0 z-10 order-last border-t-2 border-rim bg-surface pb-safe wide:top-0 wide:order-first wide:h-dvh wide:w-60 wide:border-t-0 wide:border-r-2 wide:p-4">
        <div className="hidden px-3 pt-2 pb-8 text-enamel wide:block">
          <Logo />
        </div>
        <Navigation />
      </header>
      <main className="mx-auto w-full max-w-5xl grow px-safe py-6 wide:px-10 wide:py-10">{children}</main>
    </div>
  );
}
