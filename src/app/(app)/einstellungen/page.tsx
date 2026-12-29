import { Carrot, History, KeyRound, Mail, MailWarning, MonitorSmartphone, ScanBarcode, ShieldCheck, Sparkles, Store, Target, User, Users, Weight } from "lucide-react";
import type { ReactNode } from "react";
import { z } from "zod";
import { backupStatus } from "@/domain/backup-schedule";
import { FOOD_SOURCE } from "@/domain/food-source";
import { env, isOnServer } from "@/env";
import { DoneMessage } from "@/forms/done-message";
import { GUIDE_URL } from "@/guide-url";
import type { I18n } from "@/i18n/client";
import { fill, formatList } from "@/i18n/format";
import { readSharedLastBackup } from "@/last-backup";
import { getAiUsage } from "@/server/ai/usage";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { mailState } from "@/server/mail/state";
import { listPeople } from "@/server/people";
import { getEmail } from "@/server/profile";
import { getTheme } from "@/server/theme";
import { getTwoFactor } from "@/server/two-factor";
import { ListRow } from "@/ui/list";
import { ListHeading } from "@/ui/list-heading";
import { PageHeader } from "@/ui/page-header";
import { ProductCredit } from "@/ui/product-credit";
import { textLinkClass } from "@/ui/text-link";
import { BackupRow, BackupWarning } from "./backup";
import { goalsText } from "./goals-text";
import { SignOut } from "./sign-out";
import { ThemeField } from "./theme-field";

export const generateMetadata = async () => ({ title: (await getI18n()).t.settings.title });

/** What was just completed elsewhere, see zwei-faktor/actions.ts. */
const query = z.object({ done: z.literal("twoFactorOff").optional().catch(undefined) });

export default async function SettingsPage({ searchParams }: { searchParams: Promise<unknown> }) {
  const ctx = await requireMember();
  const i18n = await getI18n();
  const { t } = i18n;
  const [people, twoFactor, email] = await Promise.all([listPeople(ctx), getTwoFactor(ctx), getEmail(ctx)]);
  const me = people.find(({ id }) => id === ctx.personId)!;
  const ai = ctx.role === "admin" && (await getAiUsage(ctx));
  const backup = ctx.role === "admin" && {
    status: backupStatus(await readSharedLastBackup(), new Date()),
    isEncrypted: !!env.BACKUP_PUBLIC_KEY,
    i18n,
  };
  const mails = ctx.role === "admin" && (await mailState());
  const { done } = query.parse(await searchParams);
  return (
    <>
      <PageHeader title={t.settings.title} text={fill(t.settings.who, { name: me.name })} />
      <div data-overview="" className="grid gap-6">
        {done && <DoneMessage success={done} />}
        {backup && <BackupWarning {...backup} isOnServer={isOnServer()} />}
        <div className="grid grid-cols-[minmax(0,1fr)] items-baseline gap-x-[clamp(2rem,5vw,4rem)] gap-y-6 wide:grid-cols-2">
          <div className={COLUMN}>
            <div className="grid gap-2">
              <section>
                <h2 className="mb-2 text-base">{t.settings.theme.title}</h2>
                <ThemeField saved={await getTheme()} />
              </section>
              <Group title={t.settings.you} isNamed={false}>
                <ListRow href="/einstellungen/ziele" icon={Target} title={t.goals.title} text={me.goals ? goalsText(me.goals, i18n) : undefined} />
                <ListRow href="/einstellungen/gewicht" icon={Weight} title={t.weight.title} text={t.weight.onlyYou} />
                <ListRow href="/einstellungen/profil" icon={User} title={t.profile.title} />
              </Group>
            </div>
            <Group title={t.settings.household}>
              <ListRow href="/einstellungen/personen" icon={Users} title={t.people.title} text={namesOf(people, i18n)} />
              <ListRow href="/einstellungen/produkte" icon={ScanBarcode} title={t.products.title} />
              <ListRow href="/einstellungen/lebensmittel" icon={Carrot} title={t.ownFoods.title} />
              {ctx.role === "admin" && <ListRow href="/einstellungen/abteilungen" icon={Store} title={t.shopSections.title} />}
              {ai && (
                <ListRow href="/einstellungen/ki" icon={Sparkles} title={t.ai.title} text={ai.isOn ? t.ai.on : t.ai.off} />
              )}
            </Group>
          </div>
          <div className={COLUMN}>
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
              {mails && (
                <ListRow
                  href={mails === "off" ? `${GUIDE_URL}settings.html#mail` : undefined}
                  icon={mails === "failing" ? MailWarning : Mail}
                  title={t.settings.mail.title}
                  text={t.settings.mail[mails]}
                  isWarning={mails === "failing"}
                />
              )}
              {backup && <BackupRow {...backup} />}
            </Group>
            <div className="grid gap-3">
              <p className="text-sm wrap-anywhere text-muted">{fill(t.settings.signedInAs, { email })}</p>
              <SignOut />
            </div>
            <FoodSource {...t.foodSource} products={t.productSource} />
          </div>
        </div>
      </div>
    </>
  );
}

const COLUMN = "grid grid-cols-[minmax(0,1fr)] gap-6";

/** In a large household, the names of all would be a paragraph. */
function namesOf(people: { name: string }[], { t, locale }: I18n) {
  const names = people.map(({ name }) => name);
  const shown = names.length > 4 ? [...names.slice(0, 3), fill(t.settings.morePeople, { count: names.length - 3 })] : names;
  return formatList(shown, locale);
}

type GroupProps = {
  title: string;
  /** Whether the title is there to see. Below the theme, it is clear who the rows are for. */
  isNamed?: boolean;
  children: ReactNode;
};

/** The icons and the space between them set the rows apart, so here they need no lines. */
function Group({ title, isNamed = true, children }: GroupProps) {
  return (
    <section>
      {isNamed ? <ListHeading>{title}</ListHeading> : <h2 className="sr-only">{title}</h2>}
      <ul className="-mx-4 wide:-mx-5">{children}</ul>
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
        <a href={FOOD_SOURCE.url} rel="noreferrer" className={textLinkClass}>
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
