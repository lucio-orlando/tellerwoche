import { notFound } from "next/navigation";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getSections } from "@/server/sections";
import { SettingsHeader } from "../settings-header";
import { SectionsForm } from "./sections-form";

export const generateMetadata = async () => ({ title: (await getI18n()).t.shopSections.title });

/** Where administrators bring the sections into the order of their shop. */
export default async function SectionsPage() {
  const ctx = await requireMember();
  if (ctx.role !== "admin") notFound();
  const { t } = await getI18n();
  return (
    <>
      <SettingsHeader title={t.shopSections.title} text={t.shopSections.text} />
      <SectionsForm stored={await getSections(ctx)} />
    </>
  );
}
