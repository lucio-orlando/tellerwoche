"use client";

import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { parseBarcode } from "@/domain/barcode";
import { useI18n } from "@/i18n/client";
import { CameraPicture } from "./camera-picture";
import { CameraWaiting } from "./camera-waiting";
import { NumberEntry } from "./number-entry";
import { useScanner } from "./use-scanner";

type ScannerProps = {
  /**
   * A package was shown or its number typed. The code is one of `parseBarcode`. Several packages in one
   * picture are several calls at once. If it throws, the browser reports that, and the scan goes on.
   */
  onCode(code: string, isTyped: boolean): void;
  /** A label from the scales of a shop, whose number says nothing about the food. */
  onShopLabel(): void;
  /** While something else lies over the camera, nobody means to scan. What is in view then does not count later. */
  isPaused?: boolean;
  /** Whether the button that starts the camera is there, which is the first thing to do then. */
  onOff?(isOff: boolean): void;
  /** Stands between the camera and the field for numbers. */
  children?: ReactNode;
};

type Counted = { id: number; text: string; isTyped: boolean };

/** How long the sign for a counted code stays. */
const SIGN_MS = 1_500;
const VIBRATION_MS = 60;

/**
 * Reads one package after the other with the camera, and takes typed numbers. What a code means is up to
 * the page around it, which also tells screen readers.
 *
 * On a phone, the camera reaches from edge to edge, beyond the padding of the page, and what is below lies over its lower
 * edge. It has to be at the very top, where `CAMERA_ROOM` leaves a row for the way back and the name of the page.
 */
export function Scanner({ onCode, onShopLabel, isPaused, onOff, children }: ScannerProps) {
  const { t } = useI18n();
  const viewfinder = useRef<HTMLDivElement>(null);
  const lastId = useRef(0);
  // Two packages in one picture often count one right after the other, and neither may hide the other.
  const [counted, setCounted] = useState<Counted[]>([]);
  const { video, state, start } = useScanner((code) => {
    if (isPaused) return;
    // iPhones have no vibration for websites.
    navigator.vibrate?.(VIBRATION_MS);
    count(code, false);
  });

  const isOff = state.name === "off";
  const tellOff = useEffectEvent((isOff: boolean) => onOff?.(isOff));
  useEffect(() => tellOff(isOff), [isOff]);

  function count(number: string, isTyped: boolean) {
    const barcode = parseBarcode(number);
    if (!barcode) return;
    if (barcode.kind === "product") {
      // The digits help to compare what was typed, and say nothing to whoever holds a package.
      show(isTyped ? barcode.code : t.scanner.counted, isTyped);
      onCode(barcode.code, isTyped);
    } else {
      show(t.scanner.shopLabel, isTyped);
      onShopLabel();
    }
  }

  function show(text: string, isTyped: boolean) {
    const id = ++lastId.current;
    setCounted((all) => [...all, { id, text, isTyped }]);
    setTimeout(() => setCounted((all) => all.filter((one) => one.id !== id)), SIGN_MS);
  }

  function startCamera() {
    // The button is about to go, and the focus must not go with it.
    viewfinder.current?.focus();
    start();
  }

  return (
    <div>
      <div
        ref={viewfinder}
        role="group"
        aria-label={t.scanner.camera}
        tabIndex={-1}
        data-dark
        className={`relative isolate grid ${HEIGHT} overflow-hidden bg-ground text-ink -outline-offset-4 ${EDGE_TO_EDGE} wide:rounded-[1.75rem]`}
      >
        {/* Always on the page and never hidden, as iPhones stop a video that nobody could see. */}
        <video ref={video} muted playsInline aria-hidden="true" className="absolute inset-0 -z-10 size-full object-cover" />
        <div aria-live="polite" className="grid">
          {state.name === "reading" ? (
            <CameraPicture camera={state.camera} counted={counted.filter(({ isTyped }) => !isTyped)} />
          ) : (
            <CameraWaiting state={state} onStart={startCamera} />
          )}
        </div>
      </div>
      <div
        className={`grid grid-cols-[minmax(0,1fr)] gap-5 bg-ground pt-6 max-wide:relative max-wide:-mt-7 max-wide:rounded-t-[1.75rem] max-wide:pr-safe-4 max-wide:pl-safe-4 ${EDGE_TO_EDGE}`}
      >
        {children}
        <NumberEntry onEnter={(number) => count(number, true)} added={counted.findLast(({ isTyped }) => isTyped)?.text} />
      </div>
    </div>
  );
}

/**
 * Below it, there is room for the latest package, and on wide screens also for the field for numbers. It goes by the
 * screen with all bars of the browser: if it grew while they fold away, every button below would move under the finger.
 */
const HEIGHT = "min-h-[clamp(min(14rem,40svh),100svh-26rem,27rem)] wide:min-h-[clamp(min(14rem,40svh),100svh-35rem,27rem)]";
/** The padding of `main` at the sides, taken back. */
const EDGE_TO_EDGE = "max-wide:-mr-[max(1rem,env(safe-area-inset-right))] max-wide:-ml-[max(1rem,env(safe-area-inset-left))]";
