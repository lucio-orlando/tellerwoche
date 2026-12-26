"use client";

import { CalendarDays, CookingPot, type LucideIcon, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/i18n/client";
import type { Messages } from "@/messages";

type Destination = { href: string; name: Exclude<keyof Messages["navigation"], "label">; icon: LucideIcon };

/** The main destinations in order. Each one is added together with its page. */
const DESTINATIONS: Destination[] = [
  { href: "/", name: "week", icon: CalendarDays },
  { href: "/rezepte", name: "recipes", icon: CookingPot },
  { href: "/einstellungen", name: "settings", icon: Settings },
];

/** Along the bottom of a phone, within reach of the thumb. On wide screens it stands at the side. */
export function Navigation() {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <nav aria-label={t.navigation.label}>
      <ul className="flex wide:grid wide:gap-1">
        {DESTINATIONS.map(({ href, name, icon: Icon }) => (
          <li key={href} className="flex-1">
            <Link
              href={href}
              aria-current={path === href || path.startsWith(`${href}/`) ? "page" : undefined}
              className="group grid min-h-16 place-content-center justify-items-center gap-0.5 text-sm font-medium text-muted hover:text-ink aria-[current]:text-enamel wide:flex wide:min-h-12 wide:items-center wide:justify-start wide:gap-3 wide:rounded-control wide:px-3 wide:text-base wide:aria-[current]:bg-enamel-soft"
            >
              <span className="rounded-full px-4 py-1 group-aria-[current]:bg-enamel-soft wide:p-0">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              {t.navigation[name]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
