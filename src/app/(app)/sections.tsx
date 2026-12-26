"use client";

import { createContext, type ReactNode, useContext } from "react";
import type { Section } from "@/domain/food";
import { useI18n } from "@/i18n/client";
import type { ShopSection } from "@/server/sections";

const SectionsContext = createContext<ShopSection[] | null>(null);

export function SectionsProvider({ sections, children }: { sections: ShopSection[]; children: ReactNode }) {
  return <SectionsContext value={sections}>{children}</SectionsContext>;
}

/** The sections of the household's shop in its order, each with the name to show. */
export function useSections(): { section: Section; name: string }[] {
  const { t } = useI18n();
  const sections = useContext(SectionsContext);
  if (!sections) throw new Error("useSections needs a SectionsProvider above it");
  return sections.map(({ section, label }) => ({ section, name: label ?? t.sections[section] }));
}
