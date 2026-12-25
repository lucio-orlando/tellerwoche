import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { APP_NAME } from "@/app-name";
import { I18nProvider } from "@/i18n/client";
import { getI18n } from "@/server/i18n";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: { default: APP_NAME, template: `%s – ${APP_NAME}` }, description: t.appDescription };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets the design reach behind the notch. Everything in reach of a thumb keeps the safe distance.
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const i18n = await getI18n();
  return (
    <html lang={i18n.locale}>
      <body>
        <I18nProvider {...i18n}>{children}</I18nProvider>
      </body>
    </html>
  );
}
