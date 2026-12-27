import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { PageHeader } from "@/ui/page-header";
import { WriteForm } from "./write-form";

export const generateMetadata = async () => ({ title: (await getI18n()).t.newRecipe.write });

export default async function WriteRecipePage() {
  await requireMember();
  const { t } = await getI18n();
  return (
    <div className="flex max-w-xl grow flex-col">
      <PageHeader title={t.newRecipe.write} back={{ href: "/rezepte/neu", label: t.newRecipe.title }} />
      <WriteForm />
    </div>
  );
}
