import type { Metadata, Viewport } from "next";
import { Gabarito } from "next/font/google";
import type { ReactNode } from "react";
import { APP_NAME } from "@/app-name";
import { I18nProvider } from "@/i18n/client";
import { forBrowser, getI18n } from "@/server/i18n";
import { getTheme } from "@/server/theme";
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
    // It would also turn amounts and dates into links.
    formatDetection: { telephone: false, date: false, address: false, email: false },
  };
}

export async function generateViewport(): Promise<Viewport> {
  const theme = await getTheme();
  const following = [
    { media: "(prefers-color-scheme: light)", color: GROUND.light },
    { media: "(prefers-color-scheme: dark)", color: GROUND.dark },
  ];
  return {
    width: "device-width",
    initialScale: 1,
    // Lets the design reach behind the notch. Everything in reach of a thumb keeps the safe distance.
    viewportFit: "cover",
    // Known before the styles are, so that nothing flashes white in the dark.
    colorScheme: theme === "auto" ? "light dark" : theme,
    themeColor: theme === "auto" ? following : GROUND[theme],
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [i18n, theme] = await Promise.all([getI18n(), getTheme()]);
  return (
    <html lang={i18n.locale} data-theme={theme === "auto" ? undefined : theme} className={gabarito.variable}>
      <body>
        <I18nProvider {...forBrowser(i18n)}>{children}</I18nProvider>
      </body>
    </html>
  );
}
