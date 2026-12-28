import type { Metadata } from "next";
import type { ReactNode } from "react";
import { APP_NAME } from "@/app-name";
import { dateOf, todayInZurich } from "@/domain/dates";
import { env } from "@/env";
import { fill, formatDate } from "@/i18n/format";
import { LanguageSwitch } from "@/i18n/language-switch";
import type { Locale } from "@/i18n/locale";
import { getI18n } from "@/server/i18n";
import { dayProps } from "@/ui/day";
import { FormMessage } from "@/ui/form-message";
import { Plate } from "@/ui/plate";

const REGIONS: Record<Locale, string> = { "de-CH": "de_CH", en: "en_US", es: "es_ES", fr: "fr_FR", it: "it_IT" };

/**
 * What a chat shows beside a link, such as that of an invitation. Only these pages are open to everybody, so only they
 * need it. Their address stays out of it, as it can be a key.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { t, locale } = await getI18n();
  return {
    metadataBase: new URL(env.APP_URL),
    openGraph: {
      type: "website",
      siteName: APP_NAME,
      locale: REGIONS[locale],
      description: t.appDescription,
      images: { url: "/icons/preview.png", width: 1200, height: 630, alt: APP_NAME },
    },
    twitter: { card: "summary_large_image" },
  };
}

/** A form below an area in the colour of today, which is the left half of wide screens. On low screens it is only a bar. */
export default async function PublicLayout({ children }: { children: ReactNode }) {
  const { t, locale } = await getI18n();
  const today = todayInZurich();
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] wide:grid-cols-2 wide:grid-rows-1">
      <header {...dayProps(today, today)} className="bg-day pt-safe-4 pr-safe-5 pb-4 pl-safe-5 text-on-day screen-high:pt-safe-16 screen-high:pb-6.5 wide:sticky wide:top-0 wide:grid wide:min-h-dvh wide:content-end wide:self-start wide:pr-12 wide:pb-safe-12 wide:pl-safe-12">
        <div className="@container flex items-center gap-[min(1rem,4cqi)] screen-high:flex-col screen-high:items-start screen-high:gap-3.5 wide:screen-high:gap-6">
          <span className="shrink-0 rounded-full bg-plate p-[min(0.375rem,1.5cqi)] screen-high:p-2.25 wide:screen-high:p-[2.5cqi]">
            <Plate isColourful className="size-[min(3.5rem,17cqi)] screen-high:size-[min(5.375rem,30cqi)] wide:screen-high:size-[min(13rem,34cqi)]" />
          </span>
          <div className="min-w-0">
            <p className="text-[min(1.6875rem,11cqi)] leading-none font-extrabold tracking-[-0.02em] whitespace-nowrap screen-high:text-[min(3.125rem,18cqi)] wide:screen-high:text-[min(6rem,16cqi)]">
              {APP_NAME}
            </p>
            <p className="mt-1.5 font-medium wide:screen-high:mt-3 wide:screen-high:text-lg">
              {fill(t.today, { day: formatDate(dateOf(today), locale, { weekday: "long" }) })}
            </p>
          </div>
        </div>
      </header>
      <div className="flex flex-col pr-safe-5 pb-safe-6 pl-safe-5 wide:justify-center wide:pt-safe-6">
        <main className="mx-auto w-full max-w-md pt-5 pb-6 screen-high:pt-7">
          <noscript>
            <div className="mb-5">
              <FormMessage tone="error">{t.login.needsJavaScript}</FormMessage>
            </div>
          </noscript>
          {children}
        </main>
        <footer>
          <LanguageSwitch />
        </footer>
      </div>
    </div>
  );
}
