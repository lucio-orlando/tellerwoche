"use client";

import { useEffect, useRef, useState } from "react";
import { parseBarcode } from "@/domain/barcode";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { CameraPicture } from "./camera-picture";
import { CameraWaiting } from "./camera-waiting";
import { NumberEntry } from "./number-entry";
import { useScanner } from "./use-scanner";

type ScannerProps = {
  /** A package was shown or its number typed. The code is one of `parseBarcode`. */
  onCode(code: string): void;
  /** A label from the scales of a shop, whose number says nothing about the food. */
  onShopLabel(): void;
};

/** How long the sign for a counted code stays in the picture. */
const SIGN_MS = 1_500;
const VIBRATION_MS = 60;

/**
 * Reads one package after the other with the camera, and takes typed numbers. What a code means is up to
 * the page around it. Screen readers hear the code from here, so the page should not announce it again.
 */
export function Scanner({ onCode, onShopLabel }: ScannerProps) {
  const { t } = useI18n();
  const viewfinder = useRef<HTMLDivElement>(null);
  const [counted, setCounted] = useState({ times: 0, text: "", isRecent: false });
  const { video, state, start } = useScanner((code) => {
    // iPhones have no vibration for websites.
    navigator.vibrate?.(VIBRATION_MS);
    count(code);
  });

  useEffect(() => {
    if (counted.times === 0) return;
    const timer = setTimeout(() => setCounted((last) => ({ ...last, isRecent: false })), SIGN_MS);
    return () => clearTimeout(timer);
  }, [counted.times]);

  function count(number: string) {
    const barcode = parseBarcode(number);
    if (!barcode) return;
    const text = barcode.kind === "product" ? barcode.code : t.scanner.shopLabel;
    setCounted(({ times }) => ({ times: times + 1, text, isRecent: true }));
    if (barcode.kind === "product") onCode(barcode.code);
    else onShopLabel();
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
            <CameraPicture camera={state.camera} counted={counted.isRecent ? counted : null} />
          ) : (
            <CameraWaiting state={state} onStart={startCamera} />
          )}
        </div>
      </div>
      <NumberEntry onEnter={count} />
      <p role="status" className="sr-only">
        {/* A new element each time, or the same code would not be read out again. The digits one by one. */}
        {counted.times > 0 && (
          <span key={counted.times}>{fill(t.scanner.counted, { code: counted.text.replace(/\d(?=\d)/g, "$& ") })}</span>
        )}
      </p>
    </div>
  );
}
