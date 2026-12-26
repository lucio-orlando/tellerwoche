"use client";

import { useRef, useState } from "react";
import { parseBarcode } from "@/domain/barcode";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { CameraPicture } from "./camera-picture";
import { CameraWaiting } from "./camera-waiting";
import { NumberEntry } from "./number-entry";
import { useScanner } from "./use-scanner";

type ScannerProps = {
  /**
   * A package was shown or its number typed. The code is one of `parseBarcode`. Several packages in one
   * picture are several calls at once. If it throws, the browser reports that, and the scan goes on.
   */
  onCode(code: string): void;
  /** A label from the scales of a shop, whose number says nothing about the food. */
  onShopLabel(): void;
};

type Counted = { id: number; text: string; isTyped: boolean; isRecent: boolean };

/** How long the sign for a counted code stays. */
const SIGN_MS = 1_500;
const VIBRATION_MS = 60;

/**
 * Reads one package after the other with the camera, and takes typed numbers. What a code means is up to
 * the page around it. Screen readers hear the code from here, so the page should not announce it again.
 */
export function Scanner({ onCode, onShopLabel }: ScannerProps) {
  const { t } = useI18n();
  const viewfinder = useRef<HTMLDivElement>(null);
  const lastId = useRef(0);
  // Two packages in one picture often count one right after the other, and neither may hide the other.
  const [counted, setCounted] = useState<Counted[]>([]);
  const { video, state, start } = useScanner((code) => {
    // iPhones have no vibration for websites.
    navigator.vibrate?.(VIBRATION_MS);
    count(code, false);
  });
  const signs = counted.filter(({ isRecent }) => isRecent);

  function count(number: string, isTyped: boolean) {
    const barcode = parseBarcode(number);
    if (!barcode) return;
    const text = barcode.kind === "product" ? barcode.code : t.scanner.shopLabel;
    show(text, isTyped);
    if (barcode.kind === "product") onCode(barcode.code);
    else onShopLabel();
  }

  function show(text: string, isTyped: boolean) {
    const id = ++lastId.current;
    // The text stays for screen readers after the sign has gone, as some read it late.
    setCounted((all) => [...all.filter(({ isRecent }) => isRecent), { id, text, isTyped, isRecent: true }]);
    setTimeout(() => setCounted((all) => all.map((one) => (one.id === id ? { ...one, isRecent: false } : one))), SIGN_MS);
  }

  function startCamera() {
    // The button is about to go, and the focus must not go with it.
    viewfinder.current?.focus();
    start();
  }

  return (
    <div className="grid gap-5">
      <div
        ref={viewfinder}
        role="group"
        aria-label={t.scanner.camera}
        tabIndex={-1}
        className="relative isolate grid min-h-[min(22rem,60dvh)] overflow-hidden rounded-card border-2 border-rim bg-surface"
      >
        {/* Always on the page and never hidden, as iPhones stop a video that nobody could see. */}
        <video ref={video} muted playsInline aria-hidden="true" className="absolute inset-0 -z-10 size-full object-cover" />
        <div aria-live="polite" className="grid">
          {state.name === "reading" ? (
            <CameraPicture camera={state.camera} counted={signs.filter(({ isTyped }) => !isTyped)} />
          ) : (
            <CameraWaiting state={state} onStart={startCamera} />
          )}
        </div>
      </div>
      <NumberEntry onEnter={(number) => count(number, true)} added={signs.findLast(({ isTyped }) => isTyped)?.text} />
      {/* Only what is new is read out: a new element each time, also for the same code. The digits one by one. */}
      <div role="status" aria-atomic="false" className="sr-only">
        {counted.map(({ id, text }) => (
          <p key={id}>{fill(t.scanner.counted, { code: text.replace(/\d(?=\d)/g, "$& ") })}</p>
        ))}
      </div>
    </div>
  );
}
