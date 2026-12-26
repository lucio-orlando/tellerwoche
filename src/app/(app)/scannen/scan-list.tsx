"use client";

import { useState } from "react";
import { Scanner } from "@/client/scanner/scanner";
import { useI18n } from "@/i18n/client";
import { List, ListRow } from "@/ui/list";

/** The numbers that were scanned, the latest first. Nothing is saved yet: what a code does to the stock comes here. */
export function ScanList() {
  const { t } = useI18n();
  const [scans, setScans] = useState<string[]>([]);
  const add = (text: string) => setScans((earlier) => [text, ...earlier]);
  return (
    <div className="grid items-start gap-6 wide:grid-cols-2 wide:gap-8">
      <Scanner onCode={add} onShopLabel={() => add(t.scanner.shopLabel)} />
      {scans.length > 0 && (
        <section aria-labelledby="scans">
          <h2 id="scans" className="mb-3 text-lg">
            {t.scan.list}
          </h2>
          <List>
            {scans.map((text, index) => (
              <ListRow key={scans.length - index} title={text} />
            ))}
          </List>
        </section>
      )}
    </div>
  );
}
