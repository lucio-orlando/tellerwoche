import { fill, formatDate } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { listSecurityEvents } from "@/server/security-events";
import { EmptyState } from "@/ui/empty-state";
import { List, ListRow } from "@/ui/list";
import { SettingsHeader } from "../settings-header";

export const generateMetadata = async () => ({ title: (await getI18n()).t.activity.title });

export default async function ActivityPage() {
  const ctx = await requireMember();
  const { t, locale } = await getI18n();
  const events = await listSecurityEvents(ctx);
  return (
    <>
      <SettingsHeader
        title={t.activity.title}
        text={ctx.role === "admin" ? t.activity.textAdmin : t.activity.textMember}
      />
      {events.length === 0 ? (
        <EmptyState title={t.activity.title} text={t.activity.empty} />
      ) : (
        <List>
          {events.map(({ id, type, at, person, actor, address }) => {
            const facts = [
              person,
              actor && fill(t.activity.by, { name: actor }),
              formatDate(at, locale, { dateStyle: "medium", timeStyle: "short" }),
              address && fill(t.activity.from, { address }),
            ];
            return <ListRow key={id} title={t.events[type]} text={facts.filter(Boolean).join(" · ")} />;
          })}
        </List>
      )}
      <p className="mt-4 px-1 text-sm text-muted">{t.activity.kept}</p>
    </>
  );
}
