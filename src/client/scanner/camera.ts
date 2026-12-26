import { type Problem, ScannerError } from "./problem";

export type Camera = {
  stream: MediaStream;
  /** False once it has ended, and while the phone gives its picture to nobody or to another app. */
  isLive(): boolean;
  /** Null if the camera has no light, or the browser does not lend it. */
  setLight: ((on: boolean) => Promise<void>) | null;
  close(): void;
};

/**
 * An EAN-13 is 31 mm wide and has 95 bars and gaps, and each needs more than one pixel. An upright phone
 * takes it with the short side of the picture, so 720 pixels would end at 30 cm. More pictures a second
 * than needed would only warm the phone.
 */
const PICTURE = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 24 } };

const PROBLEMS: Record<string, Problem> = {
  NotAllowedError: "refused",
  SecurityError: "refused",
  NotFoundError: "missing",
  OverconstrainedError: "missing",
};

/** Asks for the camera at the back. The question cannot be taken back, so a late answer stops the camera again. */
export async function openCamera(signal: AbortSignal): Promise<Camera> {
  // Browsers leave it out on pages without encryption, whatever the types say.
  if (!navigator.mediaDevices) throw new ScannerError("insecure");
  const stream = await navigator.mediaDevices
    .getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, ...PICTURE } })
    .catch((error: unknown) => {
      throw new ScannerError((error instanceof Error && PROBLEMS[error.name]) || "busy");
    });
  const close = () => stream.getTracks().forEach((track) => track.stop());
  if (signal.aborted) {
    close();
    throw signal.reason;
  }
  const track = stream.getVideoTracks()[0]!;
  return {
    stream,
    isLive: () => track.readyState === "live" && !track.muted,
    setLight: hasLight(track) ? (on) => track.applyConstraints({ advanced: [{ torch: on } as object] }) : null,
    close,
  };
}

/** The types of the browser do not know the light yet, and older browsers have no list of abilities. */
const hasLight = (track: MediaStreamTrack) =>
  (track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch === true;

/** Whether the browser says that it need not ask. Not all of them tell. */
export async function isCameraAllowed(): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: "camera" })).state === "granted";
  } catch {
    return false;
  }
}
