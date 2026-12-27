"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, type ReactNode, useContext } from "react";
import { initialOf } from "@/domain/initial";
import { useI18n } from "@/i18n/client";

const NameContext = createContext("");

/** `name` is that of whoever is signed in. */
export function SettingsLinkProvider({ name, children }: { name: string; children: ReactNode }) {
  return <NameContext value={name}>{children}</NameContext>;
}

/**
 * The way to the settings, with the first letter of whoever is signed in. It stands at the end of the header of each
 * of the four places, and on wide screens in the bar at the top instead, so that there is always one of them.
 */
export function SettingsLink({ isInBar }: { isInBar?: boolean }) {
  const { t } = useI18n();
  const name = useContext(NameContext);
  const isHere = usePathname().startsWith("/einstellungen");
  return (
    <Link
      href="/einstellungen"
      aria-label={t.navigation.settings}
      aria-current={isHere ? "page" : undefined}
      // Beside a title in large letters, the button does not grow, as the title needs the room.
      className={`size-11 shrink-0 place-items-center rounded-full bg-ink font-bold text-ground hover:bg-ink/85 aria-[current]:ring-2 aria-[current]:ring-ink aria-[current]:ring-offset-2 aria-[current]:ring-offset-ground aria-[current]:outline-offset-6 forced-colors:border-2 @max-[20rem]:size-[44px] ${isInBar ? "hidden wide:grid" : "grid wide:hidden"}`}
    >
      {initialOf(name)}
    </Link>
  );
}
