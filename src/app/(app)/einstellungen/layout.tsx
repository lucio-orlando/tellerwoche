import type { ReactNode } from "react";

/** Forms and lists stay narrow enough to read on wide screens. The overview has two columns there, which are. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return <div className="flex max-w-xl grow flex-col wide:has-data-overview:max-w-none">{children}</div>;
}
