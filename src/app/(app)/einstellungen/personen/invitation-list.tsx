"use client";

import { useState } from "react";
import { AnswerMessage } from "@/forms/action-button";
import { useFocusOnAnswer } from "@/forms/action-form";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { List, ListRow } from "@/ui/list";
import { PendingButton } from "@/ui/pending-button";
import { revokeInvitationAction } from "./actions";

type Invitation = { id: string; title: string; text: string };

/** One state for all rows, as the row of a revoked invitation is gone when the answer arrives. */
export function InvitationList({ invitations }: { invitations: Invitation[] }) {
  const { t } = useI18n();
  const [state, revoke, pending] = useAction(revokeInvitationAction, {});
  const [chosen, setChosen] = useState<string>();
  const [isAsking, setIsAsking] = useState(false);
  const body = useFocusOnAnswer<HTMLDivElement>(state);
  const ask = (id: string) => {
    setChosen(id);
    setIsAsking(true);
  };
  return (
    <div ref={body} className="grid gap-2 empty:hidden">
      {invitations.length > 0 && <h2 className="px-1 text-base">{t.people.invitations}</h2>}
      <AnswerMessage state={state} />
      {invitations.length > 0 && (
        <List>
          {invitations.map(({ id, title, text }) => (
            <ListRow
              key={id}
              title={title}
              text={text}
              action={
                <PendingButton variant="secondary" pending={pending} onClick={() => ask(id)}>
                  {t.people.revoke}
                </PendingButton>
              }
            />
          ))}
        </List>
      )}
      <ConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title={t.people.revokeTitle}
        text={t.people.revokeText}
        confirm={t.people.revoke}
        tone="danger"
        onConfirm={() => chosen && revoke({ id: chosen })}
      />
    </div>
  );
}
