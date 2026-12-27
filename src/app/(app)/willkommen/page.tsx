import { redirect } from "next/navigation";
import { PageOf } from "@/forms/page-of";
import { fill } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { listPeople, needsWelcome } from "@/server/people";
import { PageHeader } from "@/ui/page-header";
import { WelcomeForm } from "./welcome-form";

export const generateMetadata = async () => ({ title: (await getI18n()).t.welcome.title });

/** Shown once after the first login. */
export default async function WelcomePage() {
  const ctx = await requireMember();
  if (!(await needsWelcome(ctx))) redirect("/");
  const { t } = await getI18n();
  const me = (await listPeople(ctx)).find(({ id }) => id === ctx.personId)!;
  return (
    <div className="flex max-w-xl grow flex-col">
      <PageHeader title={fill(t.welcome.greeting, { name: me.name })} text={t.welcome.text} />
      <PageOf person={ctx.personId}>
        <WelcomeForm />
      </PageOf>
    </div>
  );
}
