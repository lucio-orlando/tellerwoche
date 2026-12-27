import type { ReactNode } from "react";

/** Forms and lists stay narrow enough to read on wide screens. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return <div className="flex max-w-xl grow flex-col">{children}</div>;
}
