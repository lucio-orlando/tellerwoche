import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { PageHeader } from "@/ui/page-header";
import { openRecipe } from "../open-recipe";
import { EditForm } from "./edit-form";

export const generateMetadata = async () => ({ title: (await getI18n()).t.recipeForm.edit });

export default async function EditRecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { id, version, title, servings, steps } = await openRecipe(await requireMember(), params);
  const { t } = await getI18n();
  return (
    <div className="flex max-w-xl grow flex-col">
      <PageHeader title={t.recipeForm.edit} back={{ href: `/rezepte/${id}`, label: title }} />
      <EditForm recipe={{ id, version, title, servings, steps }} />
    </div>
  );
}
