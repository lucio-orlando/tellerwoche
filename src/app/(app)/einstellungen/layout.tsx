import type { ReactNode } from "react";

/** Forms and lists stay narrow enough to read on wide screens. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return <div className="max-w-xl">{children}</div>;
}
