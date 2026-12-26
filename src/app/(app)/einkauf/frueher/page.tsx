import { dateOf } from "@/domain/dates";
import { fill, formatDays, plural } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { getI18n } from "@/server/i18n";
import { getClosedLists, MAX_CLOSED_LISTS } from "@/server/shopping";
import { EmptyState } from "@/ui/empty-state";
import { List, ListRow } from "@/ui/list";
import { PageHeader } from "@/ui/page-header";

export const generateMetadata = async () => ({ title: (await getI18n()).t.shopping.earlier });

export default async function EarlierListsPage() {
  const lists = await getClosedLists(await requireMember());
  const { t, locale } = await getI18n();
  const { title, earlier, closed, done } = t.shopping;
  const isFull = lists.length === MAX_CLOSED_LISTS;
  return (
    <>
      <PageHeader title={earlier} text={isFull ? fill(closed.last, { count: String(MAX_CLOSED_LISTS) }) : undefined} back={{ href: "/einkauf", label: title }} />
      {lists.length === 0 ? (
        <EmptyState title={closed.empty} text={closed.emptyText} />
      ) : (
        <List>
          {lists.map(({ id, startDate, endDate, counts: { needed, bought } }) => (
            <ListRow
              key={id}
              title={formatDays(dateOf(startDate), dateOf(endDate), locale, "long")}
              text={[plural(done.bought, bought, locale), needed > 0 && plural(closed.counts, needed, locale)].filter(Boolean).join(", ")}
              href={`/einkauf/frueher/${id}`}
            />
          ))}
        </List>
      )}
    </>
  );
}
