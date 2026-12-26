import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { Card } from "@/ui/card";
import { PageHeader } from "@/ui/page-header";
import { WriteForm } from "./write-form";

export const generateMetadata = async () => ({ title: (await getI18n()).t.newRecipe.write });

export default async function WriteRecipePage() {
  await requireMember();
  const { t } = await getI18n();
  return (
    <div className="max-w-xl">
      <PageHeader title={t.newRecipe.write} back={{ href: "/rezepte/neu", label: t.newRecipe.title }} />
      <Card>
        <WriteForm />
      </Card>
    </div>
  );
}
