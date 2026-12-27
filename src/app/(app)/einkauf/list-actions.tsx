"use client";

import { Plus, ScanBarcode } from "lucide-react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { ActionBar } from "@/ui/action-bar";
import { Button, buttonClass } from "@/ui/button";
import { wayToScanner } from "../scannen/way";
import { AddItem } from "./add-item";

/** "main" unless something else on the page is, and "none" where the page leads there itself. */
type Scan = "main" | "quiet" | "none";

type PhoneProps = {
  scan: Scan;
  /** Leads to the field at the end of the list. */
  onNote: () => void;
};

/** On a phone, in sight right above the navigation. */
export function ListBar(props: PhoneProps) {
  return (
    // Without a box, as the bar only stays in sight as long as what is around it.
    <div className="hidden max-wide:@min-[18rem]:screen-high:contents">
      <ActionBar>
        <PhoneActions {...props} />
      </ActionBar>
    </div>
  );
}

/** Before the list, exactly where `ActionBar` has no room to stay in sight: at the end of the page, both would be far away. */
export function ListTop(props: PhoneProps) {
  return (
    <div className="pointer-events-auto flex flex-wrap gap-2 pt-2 pb-3 *:flex-auto @min-[18rem]:screen-high:hidden wide:hidden">
      <PhoneActions {...props} />
    </div>
  );
}

function PhoneActions({ scan, onNote }: PhoneProps) {
  const { t } = useI18n();
  return (
    <>
      <ScanLink scan={scan} text={t.scan.title} />
      <Button variant="secondary" onClick={onNote}>
        <Plus className="size-5.5" aria-hidden="true" />
        {t.shopping.note}
      </Button>
    </>
  );
}

/** On wide screens, beside the list. */
export function ListSide({ scan, onAdd }: { scan: Scan; onAdd: (text: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="pointer-events-auto z-10 -mt-3 grid gap-2.5 bg-ground pt-3 pb-4 max-wide:hidden screen-high:sticky screen-high:top-navigation">
      <AddItem look="field" onAdd={onAdd} />
      <ScanLink scan={scan} text={t.shopping.scan} />
    </div>
  );
}

function ScanLink({ scan, text }: { scan: Scan; text: string }) {
  if (scan === "none") return null;
  return (
    <Link href={wayToScanner("/einkauf")} className={buttonClass(scan === "main" ? "primary" : "secondary")}>
      <ScanBarcode className="size-5.5" aria-hidden="true" />
      {text}
    </Link>
  );
}
