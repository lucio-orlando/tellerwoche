import type Link from "next/link";
import type { ComponentProps } from "react";
import { useWayBack } from "@/client/use-way-back";
import { useI18n } from "@/i18n/client";
import type { Place } from "./way";

export type WayOn = { href: string; label: string; onNavigate: NonNullable<ComponentProps<typeof Link>["onNavigate"]> };

/** Where the scanning ends: where it began, or else in the stock, where the packages are. For the arrow and the button. */
export function useWayOn(from: Place | undefined): WayOn {
  const { t } = useI18n();
  const goBack = useWayBack();
  const place = from ?? "vorrat";
  return {
    href: `/${place}`,
    label: { einkauf: t.shopping.title, vorrat: t.stock.title }[place],
    onNavigate: (event) => {
      // Any other page before this one is not what the label says.
      if (from && goBack()) event.preventDefault();
    },
  };
}
