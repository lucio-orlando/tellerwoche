import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getPantry } from "@/server/pantry";
import { Pantry } from "./pantry";

export const generateMetadata = async () => ({ title: (await getI18n()).t.stock.title });

export default async function PantryPage() {
  const ctx = await requireMember();
  const now = new Date();
  return <Pantry foods={await getPantry(ctx, now)} readAt={now.toISOString()} />;
}
