"use client";

import { Plus, ScanBarcode } from "lucide-react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { ActionBar } from "@/ui/action-bar";
import { Button, buttonClass } from "@/ui/button";
import { AddItem } from "./add-item";

type ListActionsProps = {
  /** "main" unless something else on the page is, and "none" where the page leads there itself. */
  scan: "main" | "quiet" | "none";
};

/** On a phone, right above the navigation. The button leads to the field at the end of the list. */
export function ListBar({ scan, onNote }: ListActionsProps & { onNote: () => void }) {
  const { t } = useI18n();
  return (
    // Without a box, as the bar only stays in sight as long as what is around it.
    <div className="contents wide:hidden">
      <ActionBar>
        <ScanLink scan={scan} text={t.scan.title} />
        <Button variant="secondary" onClick={onNote}>
          <Plus className="size-5.5" aria-hidden="true" />
          {t.shopping.note}
        </Button>
      </ActionBar>
    </div>
  );
}

/** On wide screens, beside the list. */
export function ListSide({ scan, onAdd }: ListActionsProps & { onAdd: (text: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="pointer-events-auto z-10 -mt-3 grid gap-2.5 bg-ground pt-3 pb-4 max-wide:hidden screen-high:sticky screen-high:top-19">
      <AddItem look="field" onAdd={onAdd} />
      <ScanLink scan={scan} text={t.shopping.scan} />
    </div>
  );
}

function ScanLink({ scan, text }: ListActionsProps & { text: string }) {
  if (scan === "none") return null;
  return (
    <Link href="/scannen" className={buttonClass(scan === "main" ? "primary" : "secondary")}>
      <ScanBarcode className="size-5.5" aria-hidden="true" />
      {text}
    </Link>
  );
}
