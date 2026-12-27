import { PenLine } from "lucide-react";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { List, ListRow } from "@/ui/list";
import { PageHeader } from "@/ui/page-header";
import { ImportForms } from "./import-forms";

export const generateMetadata = async () => ({ title: (await getI18n()).t.newRecipe.title });

export default async function NewRecipePage() {
  await requireMember();
  const { t } = await getI18n();
  return (
    <div className="max-w-xl">
      <PageHeader title={t.newRecipe.title} back={{ href: "/rezepte", label: t.recipes.title }} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-10">
        <ImportForms>
          <List>
            <ListRow href="/rezepte/neu/selbst" icon={PenLine} title={t.newRecipe.write} text={t.newRecipe.writeText} />
          </List>
        </ImportForms>
      </div>
    </div>
  );
}
