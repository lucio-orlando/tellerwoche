import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getProducts } from "@/server/products";
import { SettingsHeader } from "../settings-header";
import { Products } from "./products";

export const generateMetadata = async () => ({ title: (await getI18n()).t.products.title });

/** What every scanned code stands for, to set it right. */
export default async function ProductsPage() {
  const ctx = await requireMember();
  const { t } = await getI18n();
  return (
    <>
      <SettingsHeader title={t.products.title} text={t.products.text} />
      <Products products={await getProducts(ctx)} />
    </>
  );
}
