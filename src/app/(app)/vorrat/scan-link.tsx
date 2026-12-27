import { ScanBarcode } from "lucide-react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { ActionBar } from "@/ui/action-bar";
import { buttonClass } from "@/ui/button";
import { wayToScanner } from "../scannen/way";

type ScanLinkProps = {
  /** Something else on the page comes first. */
  isQuiet: boolean;
};

/** The way to the scanner. It is on the page three times, and only one of them is there at a time. */
export function ScanLink({ isQuiet }: ScanLinkProps) {
  const { t } = useI18n();
  return (
    <Link href={wayToScanner("/vorrat")} className={buttonClass(isQuiet ? "secondary" : "primary")}>
      <ScanBarcode className="size-5.5" aria-hidden="true" />
      {t.scan.title}
    </Link>
  );
}

/** On a phone, in sight right above the navigation. */
export function ScanBar(props: ScanLinkProps) {
  return (
    // Without a box, as the bar only stays in sight as long as what is around it.
    <div className="hidden max-wide:@min-[18rem]:screen-high:contents">
      <ActionBar>
        <ScanLink {...props} />
      </ActionBar>
    </div>
  );
}

/** Among the rows, exactly where `ActionBar` has no room to stay in sight: at the end of the page, it would be far away. */
export function ScanTop(props: ScanLinkProps) {
  return (
    <div className="grid py-3 @min-[18rem]:screen-high:hidden wide:hidden">
      <ScanLink {...props} />
    </div>
  );
}
