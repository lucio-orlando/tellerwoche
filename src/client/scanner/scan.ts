import { type Camera, isCameraAllowed, openCamera } from "./camera";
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
/** Browsers do not say when they ask for the camera, but without a question they are faster than this. */
const QUESTION_MS = 1_000;

/** "asking": the browser probably asks somebody to allow the camera. */
export type Progress = { name: "loading" } | { name: "asking" } | { name: "reading"; camera: Camera };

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
  // At the same time as the camera, for which iPhones ask only right after a tap.
  const loading = loadReader();
  // Reported below, where it is needed. The question for the camera may still be open then.
  loading.catch(() => {});
  for (;;) {
    await untilVisible(signal);
    onProgress({ name: "loading" });
    const camera = await openAndTell(signal, () => onProgress({ name: "asking" }));
    const openedAt = performance.now();
    try {
      onProgress({ name: "loading" });
      await whileSeen(signal, async (signal) => {
        const [read, isShown] = await Promise.all([loading, show(camera.stream, video, signal)]);
        // Nobody can blame the camera while the page is hidden.
        if (!isShown && !document.hidden) throw new ScannerError("dark");
        if (!isShown) return;
        onProgress({ name: "reading", camera });
        await readWhileLive(video, camera, read, signal, onRead);
      });
    } finally {
      camera.close();
      video.srcObject = null;
    }
    if (!document.hidden && performance.now() - openedAt < SHORT_LIFE_MS) throw new ScannerError("dark");
  }
}

/** Opens the camera, and tells if that takes so long that the browser is probably asking somebody. */
async function openAndTell(signal: AbortSignal, onQuestion: () => void): Promise<Camera> {
  let isAnswered = false;
  const timer = setTimeout(async () => {
    const isAllowed = await isCameraAllowed();
    if (!isAllowed && !isAnswered && !signal.aborted) onQuestion();
  }, QUESTION_MS);
  try {
    return await openCamera(signal);
  } finally {
    isAnswered = true;
    clearTimeout(timer);
  }
}

/** Works until it is done or the page was hidden for too long. The work has to stop when its own signal aborts. */
async function whileSeen(signal: AbortSignal, work: (signal: AbortSignal) => Promise<void>) {
  signal.throwIfAborted();
  const end = new AbortController();
  signal.addEventListener("abort", () => end.abort(signal.reason), { signal: end.signal });
  try {
    await Promise.race([work(end.signal), untilHiddenFor(HIDDEN_MS, end.signal)]);
  } finally {
    end.abort();
  }
}

async function untilHiddenFor(ms: number, signal: AbortSignal) {
  do {
    if (!document.hidden) await visibilityChange(signal);
  } while (await untilVisible(signal, ms));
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

/** Ends when the camera is lost, or when its picture stands still. */
async function readWhileLive(
  video: HTMLVideoElement,
  camera: Camera,
  read: Reader,
  signal: AbortSignal,
  onRead: Scan["onRead"],
) {
  let liveAt = performance.now();
  let lastPicture = -1;
  while (performance.now() - liveAt < DARK_MS) {
    if (document.hidden) {
      await untilVisible(signal);
      liveAt = performance.now();
    }
    const startedAt = performance.now();
    // The time of a video that was paused, or gets no new pictures, stands still.
    if (camera.isLive() && video.currentTime !== lastPicture) {
      lastPicture = video.currentTime;
      const readings = await read(video);
      signal.throwIfAborted();
      onRead(readings);
      liveAt = performance.now();
    }
    await pause(Math.max(REST_MS, INTERVAL_MS - (performance.now() - startedAt)), signal);
  }
}

const visibilityChange = (signal: AbortSignal, ms?: number) =>
  waitFor({ on: document, name: "visibilitychange" }, signal, ms);

/** Says whether somebody sees the page, at the latest after `ms`. */
const untilVisible = async (signal: AbortSignal, ms?: number) => !document.hidden || (await visibilityChange(signal, ms));
