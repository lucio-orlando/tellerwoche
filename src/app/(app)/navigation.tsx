"use client";

import { CalendarDays, CookingPot, type LucideIcon, Refrigerator, Settings, ShoppingBasket } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/i18n/client";
import type { Messages } from "@/messages";

type Destination = { href: string; /** Another page that belongs to it. */ also?: string; name: Exclude<keyof Messages["navigation"], "label">; icon: LucideIcon };

/** The main destinations in order. Each one is added together with its page. */
const DESTINATIONS: Destination[] = [
  { href: "/", name: "week", icon: CalendarDays },
  { href: "/einkauf", name: "shopping", icon: ShoppingBasket },
  { href: "/rezepte", name: "recipes", icon: CookingPot },
  { href: "/vorrat", name: "stock", icon: Refrigerator, also: "/scannen" },
  { href: "/einstellungen", name: "settings", icon: Settings },
];

/** Along the bottom of a phone, within reach of the thumb. On wide screens it stands at the side. */
export function Navigation() {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <nav aria-label={t.navigation.label} className="@container">
      <ul className="flex px-[1cqi] wide:grid wide:gap-1 wide:px-0">
        {DESTINATIONS.map(({ href, also, name, icon: Icon }) => (
          <li key={href} className="flex-auto">
            <Link
              href={href}
              aria-current={path === href || path === also || path.startsWith(`${href}/`) ? "page" : undefined}
              className="group grid min-h-16 grid-cols-[minmax(0,1fr)] content-center justify-items-center gap-0.5 py-1 font-medium text-muted hover:text-ink aria-[current]:text-ink wide:flex wide:min-h-12 wide:items-center wide:justify-start wide:gap-3 wide:rounded-field wide:px-3 wide:aria-[current]:bg-quiet"
            >
              <span className="grid w-full max-w-13 place-items-center rounded-full py-1 group-aria-[current]:bg-quiet wide:w-auto wide:p-0">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              {/* As large as the longest five words fit beside each other. */}
              <span className="px-[0.5cqi] text-[min(var(--text-nav),4.6cqi)] whitespace-nowrap wide:p-0 wide:text-base">
                {t.navigation[name]}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
