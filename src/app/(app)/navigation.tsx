"use client";

import { BookOpen, CalendarDays, type LucideIcon, Refrigerator, ShoppingBasket } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/i18n/client";
import type { Messages } from "@/messages";

type Place = { href: string; /** Another page that belongs to it. */ also?: string; name: Exclude<keyof Messages["navigation"], "label" | "settings">; icon: LucideIcon };

const PLACES: Place[] = [
  { href: "/", name: "week", icon: CalendarDays },
  { href: "/einkauf", name: "shopping", icon: ShoppingBasket },
  { href: "/rezepte", name: "recipes", icon: BookOpen },
  { href: "/vorrat", name: "stock", icon: Refrigerator, also: "/scannen" },
];

/** The four places, along the bottom of a phone within reach of the thumb. On wide screens they stand in the bar at the top. */
export function Navigation() {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <nav aria-label={t.navigation.label} className="@container wide:@container-normal">
      <ul className="grid grid-cols-4 px-[1cqi] wide:flex wide:gap-2 wide:px-0">
        {PLACES.map(({ href, also, name, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={path === href || path === also || path.startsWith(`${href}/`) ? "page" : undefined}
              className="group grid min-h-(--navigation) grid-cols-[minmax(0,1fr)] content-center justify-items-center gap-0.75 rounded-field font-semibold text-muted -outline-offset-3 hover:text-ink aria-[current]:text-ink wide:flex wide:min-h-11 wide:items-center wide:rounded-full wide:px-3.5 week:max-[80rem]:px-3 wide:outline-offset-2 wide:aria-[current]:bg-quiet forced-colors:aria-[current]:underline"
            >
              <Icon className="size-6 group-aria-[current]:stroke-[2.6] wide:hidden" aria-hidden="true" />
              {/* As large as the longest four words fit beside each other. */}
              <span className="text-[min(var(--text-nav),5.4cqi)] leading-tight whitespace-nowrap wide:text-base">{t.navigation[name]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
