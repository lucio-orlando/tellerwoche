"use client";

import { AnswerMessage } from "@/forms/action-button";
import { useFocusOnAnswer } from "@/forms/action-form";
import { LateNote } from "@/forms/late-note";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { List, ListRow } from "@/ui/list";
import { PendingButton } from "@/ui/pending-button";
import { endDevicesAction } from "./actions";

type Device = { id: string; name: string; lastSeen: string; current: boolean };

/** One form state for all rows, as the row of an ended device is gone when the answer arrives. */
export function DeviceList({ devices }: { devices: Device[] }) {
  const { t } = useI18n();
  const [state, end, pending, isLate] = useAction(endDevicesAction, {});
  const body = useFocusOnAnswer<HTMLDivElement>(state);
  return (
    <div ref={body} className="grid gap-5">
      <AnswerMessage state={state} />
      <List>
        {devices.map(({ id, name, lastSeen, current }) => (
          <ListRow
            key={id}
            title={name}
            text={current ? t.devices.current : lastSeen}
            action={
              !current && (
                <PendingButton
                  variant="secondary"
                  pending={pending}
                  aria-label={fill(t.devices.endOf, { device: name })}
                  onClick={() => end({ id })}
                >
                  {t.devices.end}
                </PendingButton>
              )
            }
          />
        ))}
      </List>
      {devices.length > 2 && (
        <PendingButton variant="secondary" pending={pending} onClick={() => end()}>
          {t.devices.endOthers}
        </PendingButton>
      )}
      <LateNote isLate={isLate} about="press" />
    </div>
  );
}
