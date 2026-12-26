import type { MetadataRoute } from "next";
import { APP_NAME } from "@/app-name";
import { getI18n } from "@/server/i18n";
import { GROUND } from "@/theme-colors";

/** What a phone needs to put the app on its Home Screen. It starts with the week, and needs a connection. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { t, locale } = await getI18n();
  const icon = (file: string, size: number, purpose: "any" | "maskable") => ({
    src: `/icons/${file}-${size}.png`, sizes: `${size}x${size}`, type: "image/png", purpose,
  });
  return {
    id: "/",
    name: APP_NAME,
    short_name: APP_NAME,
    description: t.appDescription,
    lang: locale,
    start_url: "/",
    scope: "/",
    display: "standalone",
    // There is only one value for both, as the manifest knows no dark colours. The pages say theirs themselves.
    background_color: GROUND.light,
    theme_color: GROUND.light,
    icons: [icon("icon", 192, "any"), icon("icon", 512, "any"), icon("maskable", 512, "maskable")],
  };
}
