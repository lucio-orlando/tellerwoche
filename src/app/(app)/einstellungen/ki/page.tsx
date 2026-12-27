import { notFound } from "next/navigation";
import { fill, formatDate, plural } from "@/i18n/format";
import { getAiUsage } from "@/server/ai/usage";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getMissingTranslations, getRecipeLanguages } from "@/server/recipe-translations";
import { getCatchUp } from "@/server/translation-queue";
import { Meter } from "@/ui/meter";
import { Section } from "@/ui/section";
import { SettingsHeader } from "../settings-header";
import { formatUsd } from "./format-usd";
import { Translations } from "./translations";

export const generateMetadata = async () => ({ title: (await getI18n()).t.ai.title });

/** Shows administrators whether AI is on and what it costs, which only the server's settings change, and what it translates. */
export default async function AiPage() {
  const ctx = await requireMember();
  if (ctx.role !== "admin") notFound();
  const i18n = await getI18n();
  const { t, locale } = i18n;
  const { isOn, usedMicroUsd, limitMicroUsd, until, requestsPerDay } = await getAiUsage(ctx);
  // Before the missing ones are counted, so that none is said to be missing which is just being finished.
  const catchUp = getCatchUp(ctx);
  const [languages, missing] = await Promise.all([getRecipeLanguages(ctx), getMissingTranslations(ctx)]);
  return (
    <>
      <SettingsHeader title={t.ai.title} text={t.ai.text} />
      <div className="grid gap-10">
        <Section
          title={isOn ? t.ai.on : t.ai.off}
          text={isOn ? plural(t.ai.onText, requestsPerDay, locale) : t.ai.offText}
        />
        {isOn && (
          <Translations
            languages={languages}
            missing={missing}
            catchUp={catchUp}
            leftMicroUsd={limitMicroUsd - usedMicroUsd}
            until={formatDate(until, locale)}
            i18n={i18n}
          />
        )}
        <Section title={t.ai.cost}>
          <div className="grid gap-3">
            <p className="text-muted">
              <span className="block text-xl font-bold text-ink tabular-nums">{formatUsd(usedMicroUsd, locale)}</span>
              {fill(t.ai.ofLimit, { limit: formatUsd(limitMicroUsd, locale) })}
            </p>
            {/* A limit of 0 is used up from the start. */}
            <Meter share={limitMicroUsd > 0 ? usedMicroUsd / limitMicroUsd : 1} />
          </div>
          <div className="grid gap-2 text-muted">
            <p>{fill(t.ai.costText, { date: formatDate(until, locale) })}</p>
            <p>{t.ai.estimate}</p>
          </div>
        </Section>
      </div>
    </>
  );
}
