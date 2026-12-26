import { Check, Flashlight, FlashlightOff } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import type { Camera } from "./camera";

type CameraPictureProps = {
  camera: Camera;
  /** What has just counted, the oldest first. */
  counted: { id: number; text: string }[];
};

/** What lies over the picture of the camera. */
export function CameraPicture({ camera, counted }: CameraPictureProps) {
  const { t } = useI18n();
  return (
    <div className="grid grid-rows-[auto_1fr_3rem] items-center justify-items-center gap-3 p-3">
      <p className="rounded-control bg-panel px-3 py-1.5 text-center text-sm font-medium text-balance text-plate">
        {t.scanner.hint}
      </p>
      {counted.length > 0 && (
        // Screen readers hear the code from the scanner itself.
        <div aria-hidden="true" className="row-start-2 grid gap-2 self-end">
          <div className="absolute inset-0 rounded-card border-8 border-success" />
          {counted.map(({ id, text }) => (
            <p
              key={id}
              className="relative flex animate-rise items-center gap-2 rounded-control bg-success-soft px-4 py-3 text-lg font-bold text-success"
            >
              <Check className="size-7 shrink-0" strokeWidth={3} />
              {text}
            </p>
          ))}
        </div>
      )}
      {camera.setLight && <LightButton setLight={camera.setLight} />}
    </div>
  );
}

function LightButton({ setLight }: { setLight: NonNullable<Camera["setLight"]> }) {
  const { t } = useI18n();
  const [isOn, setIsOn] = useState(false);
  const Icon = isOn ? FlashlightOff : Flashlight;
  return (
    <button
      type="button"
      aria-pressed={isOn}
      // Phones refuse the light when they are hot or the battery is low. Then the button stays as it is.
      onClick={() => setLight(!isOn).then(() => setIsOn(!isOn), () => {})}
      className="row-start-3 flex min-h-12 items-center gap-2 justify-self-end rounded-control bg-panel px-4 font-semibold text-plate"
    >
      <Icon className="size-5" aria-hidden="true" />
      {t.scanner.light}
    </button>
  );
}
