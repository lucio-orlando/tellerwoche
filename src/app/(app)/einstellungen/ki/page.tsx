import { notFound } from "next/navigation";
import { MICRO_USD } from "@/domain/ai-cost";
import { fill, formatDate, formatNumber, plural } from "@/i18n/format";
import type { Locale } from "@/i18n/locale";
import { getAiUsage } from "@/server/ai/usage";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { Meter } from "@/ui/meter";
import { Section } from "@/ui/section";
import { SettingsHeader } from "../settings-header";

export const generateMetadata = async () => ({ title: (await getI18n()).t.ai.title });

/** Shows administrators whether AI is on and what it costs. The server's settings change both. */
export default async function AiPage() {
  const ctx = await requireMember();
  if (ctx.role !== "admin") notFound();
  const { t, locale } = await getI18n();
  const { isOn, usedMicroUsd, limitMicroUsd, until, requestsPerDay } = await getAiUsage(ctx);
  return (
    <>
      <SettingsHeader title={t.ai.title} text={t.ai.text} />
      <div className="grid gap-10">
        <Section
          title={isOn ? t.ai.on : t.ai.off}
          text={isOn ? plural(t.ai.onText, requestsPerDay, locale) : t.ai.offText}
        />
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

/** Rounded up to cents, so that a small amount never looks like nothing. */
const formatUsd = (microUsd: number, locale: Locale) =>
  formatNumber(Math.ceil(microUsd / (MICRO_USD / 100)) / 100, locale, {
    style: "currency",
    currency: "USD",
    currencyDisplay: "code",
  });
