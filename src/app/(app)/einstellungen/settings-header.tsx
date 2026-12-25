import { getI18n } from "@/server/i18n";
import { PageHeader } from "@/ui/page-header";

/** The header of a page below the settings, with the way back. */
export async function SettingsHeader({ title, text }: { title: string; text?: string }) {
  const { t } = await getI18n();
  return <PageHeader title={title} text={text} back={{ href: "/einstellungen", label: t.settings.title }} />;
}
