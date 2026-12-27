import { CameraOff, ScanBarcode } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "@/i18n/client";
import { Button } from "@/ui/button";
import { Plate } from "@/ui/plate";
import { CAMERA_ROOM } from "./camera-room";
import type { Problem } from "./problem";
import type { ScannerState } from "./use-scanner";

type CameraWaitingProps = { state: Exclude<ScannerState, { name: "reading" }>; onStart(): void };

/** What takes the place of the picture while there is none: how to start, what is going on, or what is wrong. */
export function CameraWaiting({ state, onStart }: CameraWaitingProps) {
  const { t } = useI18n();
  switch (state.name) {
    case "off":
      return (
        <Notice icon={<ScanBarcode className="size-14" strokeWidth={1.5} />} {...t.scanner.off}>
          <Button onClick={onStart}>{t.scanner.start}</Button>
        </Notice>
      );
    case "asking":
    case "loading":
      return <Notice icon={<Plate day={0} className="size-14 animate-days" />} {...t.scanner[state.name]} />;
    case "problem":
      return (
        <Notice icon={<CameraOff className="size-10" />} {...t.scanner.problems[state.problem]}>
          {canChange(state.problem) && (
            <Button variant="secondary" onClick={onStart}>
              {t.error.retry}
            </Button>
          )}
        </Notice>
      );
  }
}

/** The address of the page stays without encryption, however often somebody tries. */
const canChange = (problem: Problem) => problem !== "insecure";

type NoticeProps = { icon: ReactNode; title: string; text: string; children?: ReactNode };

function Notice({ icon, title, text, children }: NoticeProps) {
  return (
    <div className={`grid content-center justify-items-center gap-2 bg-ground text-center ${CAMERA_ROOM}`}>
      <div aria-hidden="true" className="mb-1 text-ink">
        {icon}
      </div>
      <h2 className="text-lg">{title}</h2>
      <p className="max-w-sm text-balance text-muted">{text}</p>
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}
