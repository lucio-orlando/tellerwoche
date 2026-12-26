import type { ReactNode } from "react";
import { requireMember } from "@/server/ctx";

/** Without the navigation of the app: whoever cooks needs the whole screen, and only one way out. */
export default async function CookingLayout({ children }: { children: ReactNode }) {
  // Sends visitors to the login before any of the page appears. Every page still checks for itself.
  await requireMember();
  // Isolated, so that sheets beside it lie above everything in it.
  return <div className="isolate min-h-dvh bg-surface">{children}</div>;
}
