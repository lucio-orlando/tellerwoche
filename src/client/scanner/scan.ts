import { type Camera, openCamera } from "./camera";
import { ScannerError } from "./problem";
import { loadReader, type Reader, type Reading } from "./reader";
import { pause, waitFor } from "./wait";

/** From one reading to the next. Two in a row count, so a code needs about a quarter of a second. */
const INTERVAL_MS = 125;
/** The least rest between two readings, so that a slow phone stays cool as well. */
const REST_MS = 50;
/** How long the camera stays on while nobody sees the page, for example to answer a message. */
const HIDDEN_MS = 10_000;
/** How long a phone may keep back the picture, as it does for a moment after switching apps. */
const DARK_MS = 1_500;
const FIRST_PICTURE_MS = 8_000;
/** A camera that is gone sooner than this will be gone again. */
const SHORT_LIFE_MS = 3_000;

export type Progress = { name: "asking" } | { name: "loading" } | { name: "reading"; camera: Camera };

type Scan = {
  signal: AbortSignal;
  onProgress(progress: Progress): void;
  /** Called for every picture that was read, with what is in it. */
  onRead(readings: Reading[]): void;
};

/**
 * Shows the camera in a video and reads it, until the signal aborts. Phones take the camera away when
 * people switch apps, and often do not give it back, so it is opened again whenever it is lost. Ends with
 * a `ScannerError` if that does not help.
 */
export async function scan(video: HTMLVideoElement, { signal, onProgress, onRead }: Scan): Promise<never> {
  const loading = loadReader();
  // Reported below, where it is needed. The question for the camera may still be open then.
  loading.catch(() => {});
  for (;;) {
    await untilVisible(signal);
    onProgress({ name: "asking" });
    const camera = await openCamera(signal);
    const openedAt = performance.now();
    try {
      onProgress({ name: "loading" });
      const [read, isShown] = await Promise.all([loading, show(camera.stream, video, signal)]);
      // Nobody can blame the camera while the page is hidden.
      if (!isShown && !document.hidden) throw new ScannerError("dark");
      if (isShown) {
        onProgress({ name: "reading", camera });
        await readWhileLive(video, camera, read, signal, onRead);
      }
    } finally {
      camera.close();
      video.srcObject = null;
    }
    if (!document.hidden && performance.now() - openedAt < SHORT_LIFE_MS) throw new ScannerError("dark");
  }
}

/** Says whether there is a picture. Some home screen apps on iPhones get a camera that never gives one. */
async function show(stream: MediaStream, video: HTMLVideoElement, signal: AbortSignal): Promise<boolean> {
  const firstPicture = waitFor({ on: video, name: "loadeddata" }, signal, FIRST_PICTURE_MS);
  // React does not write this into the page, and iPhones play only silent videos by themselves.
  video.muted = true;
  video.srcObject = stream;
  // If the browser refuses, the video stays paused.
  video.play().catch(() => {});
  return (await firstPicture) && !video.paused;
}

async function readWhileLive(
  video: HTMLVideoElement,
  camera: Camera,
  read: Reader,
  signal: AbortSignal,
  onRead: Scan["onRead"],
) {
  let liveAt = performance.now();
  while (performance.now() - liveAt < DARK_MS) {
    if (document.hidden) {
      if (!(await untilVisible(signal, HIDDEN_MS))) return;
      liveAt = performance.now();
    }
    const startedAt = performance.now();
    if (camera.isLive()) {
      const codes = await read(video);
      signal.throwIfAborted();
      onRead(codes);
      liveAt = performance.now();
    }
    await pause(Math.max(REST_MS, INTERVAL_MS - (performance.now() - startedAt)), signal);
  }
}

/** Says whether somebody sees the page, at the latest after `ms`. */
const untilVisible = async (signal: AbortSignal, ms?: number) =>
  !document.hidden || (await waitFor({ on: document, name: "visibilitychange" }, signal, ms));
