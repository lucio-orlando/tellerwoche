import { Carrot, History, KeyRound, MonitorSmartphone, ScanBarcode, ShieldCheck, Sparkles, Store, Target, User, Users, Weight } from "lucide-react";
import type { ReactNode } from "react";
import { z } from "zod";
import { backupStatus } from "@/domain/backup-schedule";
import { FOOD_SOURCE } from "@/domain/food-source";
import { DoneMessage } from "@/forms/done-message";
import { fill } from "@/i18n/format";
import { readSharedLastBackup } from "@/last-backup";
import { getAiUsage } from "@/server/ai/usage";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getEmail } from "@/server/profile";
import { getTheme } from "@/server/theme";
import { getTwoFactor } from "@/server/two-factor";
import { List, ListRow } from "@/ui/list";
import { ListHeading } from "@/ui/list-heading";
import { PageHeader } from "@/ui/page-header";
import { ProductCredit } from "@/ui/product-credit";
import { BackupRow, BackupWarning } from "./backup";
import { SignOut } from "./sign-out";
import { ThemeField } from "./theme-field";

export const generateMetadata = async () => ({ title: (await getI18n()).t.settings.title });

/** What was just completed elsewhere, see zwei-faktor/actions.ts. */
const query = z.object({ done: z.literal("twoFactorOff").optional().catch(undefined) });

export default async function SettingsPage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  const i18n = await getI18n();
  const { t } = i18n;
  const [twoFactor, email] = await Promise.all([getTwoFactor(ctx), getEmail(ctx)]);
  const ai = ctx.role === "admin" && (await getAiUsage(ctx));
  const backup = ctx.role === "admin" && backupStatus(await readSharedLastBackup(), new Date());
  const { done } = query.parse(await searchParams);
  return (
    <>
      <PageHeader title={t.settings.title} />
      <div className="grid gap-6">
        {done && <DoneMessage success={done} />}
        {backup && <BackupWarning status={backup} i18n={i18n} />}
        <section>
          <ListHeading>{t.settings.theme.title}</ListHeading>
          <ThemeField saved={await getTheme()} />
        </section>
        <Group title={t.settings.you}>
          <ListRow href="/einstellungen/ziele" icon={Target} title={t.goals.title} />
          <ListRow href="/einstellungen/gewicht" icon={Weight} title={t.weight.title} text={t.weight.onlyYou} />
          <ListRow href="/einstellungen/profil" icon={User} title={t.profile.title} />
        </Group>
        <Group title={t.settings.household}>
          <ListRow href="/einstellungen/personen" icon={Users} title={t.people.title} />
          <ListRow href="/einstellungen/produkte" icon={ScanBarcode} title={t.products.title} />
          <ListRow href="/einstellungen/lebensmittel" icon={Carrot} title={t.ownFoods.title} />
          {ctx.role === "admin" && <ListRow href="/einstellungen/abteilungen" icon={Store} title={t.shopSections.title} />}
          {ai && (
            <ListRow href="/einstellungen/ki" icon={Sparkles} title={t.ai.title} text={ai.isOn ? t.ai.on : t.ai.off} />
          )}
        </Group>
        <Group title={t.settings.security}>
          <ListRow
            href="/einstellungen/zwei-faktor"
            icon={ShieldCheck}
            title={t.twoFactor.title}
            text={twoFactor.isOn ? t.twoFactor.on : t.twoFactor.off}
          />
          <ListRow href="/einstellungen/passwort" icon={KeyRound} title={t.password.title} />
          <ListRow href="/einstellungen/geraete" icon={MonitorSmartphone} title={t.devices.title} />
          <ListRow href="/einstellungen/aktivitaet" icon={History} title={t.activity.title} />
          {backup && <BackupRow status={backup} i18n={i18n} />}
        </Group>
        <div className="grid gap-3">
          <p className="text-sm wrap-anywhere text-muted">{fill(t.settings.signedInAs, { email })}</p>
          <SignOut />
        </div>
        <FoodSource {...t.foodSource} products={t.productSource} />
      </div>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <ListHeading>{title}</ListHeading>
      <List>{children}</List>
    </section>
  );
}

/** The credit for the food data, which its terms of use ask for. */
function FoodSource({ title, text, products }: { title: string; text: string; products: { text: string; privacy: string } }) {
  return (
    <section className="text-sm text-muted">
      <h2 className="mb-1 text-base text-ink">{title}</h2>
      <p className="text-pretty">{text}</p>
      <p lang="de-CH" className="mt-1">
        <a href={FOOD_SOURCE.url} rel="noreferrer" className="inline-flex min-h-11 items-center font-medium text-ink underline">
          {FOOD_SOURCE.title} {FOOD_SOURCE.version}
        </a>
        <span className="block">{FOOD_SOURCE.publisher}</span>
      </p>
      <div className="mt-4">
        <ProductCredit text={products.text} />
        <p className="text-pretty">{products.privacy}</p>
      </div>
    </section>
  );
}
