import type { Metadata, Viewport } from "next";
import { Gabarito } from "next/font/google";
import type { ReactNode } from "react";
import { APP_NAME } from "@/app-name";
import { I18nProvider } from "@/i18n/client";
import { getI18n } from "@/server/i18n";
import { GROUND } from "@/theme-colors";
import "./globals.css";

// Downloaded when the app is built, and served by the app itself.
const gabarito = Gabarito({ subsets: ["latin", "latin-ext"], variable: "--font-gabarito" });

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    title: { default: APP_NAME, template: `%s – ${APP_NAME}` },
    description: t.appDescription,
    // An iPhone would otherwise suggest the title of the open page as the name of the app.
    appleWebApp: { title: APP_NAME },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets the design reach behind the notch. Everything in reach of a thumb keeps the safe distance.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: GROUND.light },
    { media: "(prefers-color-scheme: dark)", color: GROUND.dark },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const i18n = await getI18n();
  return (
    <html lang={i18n.locale} className={gabarito.variable}>
      <body>
        <I18nProvider {...i18n}>{children}</I18nProvider>
      </body>
    </html>
  );
}
