import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getActiveList, getClosedLists, getMealDays } from "@/server/shopping";
import { ShoppingScreen } from "./shopping-list";

export const generateMetadata = async () => ({ title: (await getI18n()).t.shopping.title });

export default async function ShoppingPage() {
  const ctx = await requireMember();
  const [list, mealDays, earlier] = await Promise.all([getActiveList(ctx), getMealDays(ctx), getClosedLists(ctx)]);
  return <ShoppingScreen initial={list} mealDays={mealDays} hasEarlier={earlier.length > 0} />;
}
