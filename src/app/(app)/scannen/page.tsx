import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { ScanScreen } from "./scan-screen";

export const generateMetadata = async () => ({ title: (await getI18n()).t.scan.title });

export default async function ScanPage() {
  await requireMember();
  return <ScanScreen />;
}
