import { deviceName } from "@/domain/device-name";
import { PageOf } from "@/forms/page-of";
import { fill, formatDate } from "@/i18n/format";
import { requireMember } from "@/server/ctx";
import { listDevices } from "@/server/devices";
import { getI18n } from "@/server/i18n";
import { SettingsHeader } from "../settings-header";
import { DeviceList } from "./device-list";

export const generateMetadata = async () => ({ title: (await getI18n()).t.devices.title });

export default async function DevicesPage() {
  const ctx = await requireMember();
  const { t, locale } = await getI18n();
  const devices = (await listDevices(ctx)).map(({ id, userAgent, lastSeenAt, current }) => ({
    id,
    name: deviceName(userAgent) ?? t.devices.unknown,
    lastSeen: fill(t.devices.lastSeen, {
      date: formatDate(lastSeenAt, locale, { dateStyle: "medium", timeStyle: "short" }),
    }),
    current,
  }));
  return (
    <PageOf person={ctx.personId}>
      <SettingsHeader title={t.devices.title} text={t.devices.text} />
      <DeviceList devices={devices} />
    </PageOf>
  );
}
