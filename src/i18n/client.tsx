"use client";

import { createContext, type ReactNode, useContext } from "react";
import type { BrowserMessages } from "@/messages";
import type { Locale } from "./locale";

export type I18n = { locale: Locale; t: BrowserMessages };

const I18nContext = createContext<I18n | null>(null);

/** The server passes the texts of one language, so the browser never loads the others. */
export function I18nProvider({ locale, t, children }: I18n & { children: ReactNode }) {
  return <I18nContext value={{ locale, t }}>{children}</I18nContext>;
}

/** Language and texts for client components. Server components use `getI18n`. */
export function useI18n(): I18n {
  const i18n = useContext(I18nContext);
  if (!i18n) throw new Error("useI18n needs an I18nProvider above it");
  return i18n;
}
