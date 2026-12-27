import { Check, Flashlight, FlashlightOff } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { IconButton } from "@/ui/icon-button";
import type { Camera } from "./camera";
import { CAMERA_ROOM } from "./camera-room";

type CameraPictureProps = {
  camera: Camera;
  /** What has just counted, the oldest first. */
  counted: { id: number; text: string }[];
};

/** What lies over the picture of the camera. The frame only shows how to hold a package: the whole picture is read. */
export function CameraPicture({ camera, counted }: CameraPictureProps) {
  const { t } = useI18n();
  return (
    // On wide screens, only the light lies above it.
    <div className={`grid grid-rows-[1fr_auto] items-center justify-items-center gap-3 ${CAMERA_ROOM} wide:pt-16`}>
      <div
        className={`grid h-full max-h-44 min-h-20 w-full max-w-76 place-content-center justify-items-center gap-2 rounded-[1.375rem] border-plate p-3 ${EDGES} ${counted.length > 0 ? "border-[10px]" : "border-5"}`}
      >
        {counted.map(({ id, text }) => (
          // Screen readers hear it from the page around.
          <p
            key={id}
            aria-hidden="true"
            className="flex animate-rise items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-row font-bold text-ground forced-colors:border-2"
          >
            <Check className="size-6 shrink-0" strokeWidth={3} />
            {text}
          </p>
        ))}
      </div>
      <p className="rounded-field bg-ground px-3 py-1.5 text-center font-medium text-balance @max-[20rem]:text-sm">{t.scanner.hint}</p>
      {camera.setLight && <LightButton setLight={camera.setLight} />}
    </div>
  );
}

/** Around the frame and inside of it, so that it can be seen on a white package. */
const EDGES = "shadow-[0_0_0_1px_rgb(0_0_0/0.4),inset_0_0_0_1px_rgb(0_0_0/0.4)]";

/** Only there if the camera has one. */
function LightButton({ setLight }: { setLight: NonNullable<Camera["setLight"]> }) {
  const { t } = useI18n();
  const [isOn, setIsOn] = useState(false);
  return (
    <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] wide:top-3 wide:right-3">
      <IconButton
        look="filled"
        label={t.scanner.light}
        icon={isOn ? FlashlightOff : Flashlight}
        aria-pressed={isOn}
        // Phones refuse the light when they are hot or the battery is low. Then the button stays as it is.
        onClick={() => setLight(!isOn).then(() => setIsOn(!isOn), () => {})}
      />
    </div>
  );
}
