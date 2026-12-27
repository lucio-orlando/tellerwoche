import { z } from "zod";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { ScanScreen } from "./scan-screen";
import { PLACES } from "./way";

export const generateMetadata = async () => ({ title: (await getI18n()).t.scan.title });

const query = z.object({ von: z.enum(PLACES).optional().catch(undefined) });

export default async function ScanPage({ searchParams }: { searchParams: Promise<unknown> }) {
  await requireMember();
  return <ScanScreen from={query.parse(await searchParams).von} />;
}
