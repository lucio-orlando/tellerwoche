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
/** A camera that gives pictures for less than this, twice in a row, will be gone again. */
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
  // At the same time as the camera and not before it, as a tap may no longer count for the question then.
  const loading = loadReader();
  // Reported below, where it is needed. The question for the camera may still be open then.
  loading.catch(() => {});
  let shortLives = 0;
  for (;;) {
    await untilVisible(signal);
    onProgress({ name: "loading" });
    const camera = await openAndTell(signal, () => onProgress({ name: "asking" }));
    // Nobody can blame the camera while the page is hidden.
    let shownMs = Infinity;
    try {
      onProgress({ name: "loading" });
      await whileSeen(signal, async (signal) => {
        // Before the first picture, which may be the only one.
        const pictures = countPictures(video, signal);
        const [read, isShown] = await Promise.all([loading, show(camera.stream, video, signal)]);
        // The reader may come only after this camera was closed.
        signal.throwIfAborted();
        if (!isShown && !document.hidden) throw new ScannerError("dark");
        if (!isShown) return;
        const pictureAt = performance.now();
        onProgress({ name: "reading", camera });
        shownMs = (await readWhileLive(video, camera, pictures, read, signal, onRead)) - pictureAt;
      });
    } finally {
      camera.close();
      video.srcObject = null;
    }
    // The first time may be somebody who looked at another app for a moment, which pauses the video.
    const isShort = !document.hidden && shownMs < SHORT_LIFE_MS;
    shortLives = isShort ? shortLives + 1 : 0;
    if (shortLives === 2) throw new ScannerError("dark");
  }
}

/** Opens the camera, and tells if that takes so long that the browser is probably asking somebody. */
async function openAndTell(signal: AbortSignal, onQuestion: () => void): Promise<Camera> {
  let isAnswered = false;
  setTimeout(async () => {
    const isAllowed = await isCameraAllowed();
    if (!isAllowed && !isAnswered && !signal.aborted) onQuestion();
  }, QUESTION_MS);
  try {
    return await openCamera(signal);
  } finally {
    isAnswered = true;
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
  // If the browser refuses, the video stays paused, and no more pictures come.
  video.play().catch(() => {});
  return firstPicture;
}

/** Ends when the camera is lost, or when no new pictures come. Says when the last one was there. */
async function readWhileLive(
  video: HTMLVideoElement,
  camera: Camera,
  pictures: () => number,
  read: Reader,
  signal: AbortSignal,
  onRead: Scan["onRead"],
): Promise<number> {
  let liveAt = performance.now();
  let lastPicture = pictures();
  while (performance.now() - liveAt < DARK_MS) {
    if (document.hidden) {
      await untilVisible(signal);
      liveAt = performance.now();
    }
    const startedAt = performance.now();
    if (camera.isLive() && pictures() !== lastPicture) {
      lastPicture = pictures();
      const readings = await read(video);
      signal.throwIfAborted();
      onRead(readings);
      liveAt = performance.now();
    }
    await pause(Math.max(REST_MS, INTERVAL_MS - (performance.now() - startedAt)), signal);
  }
  return liveAt;
}

/**
 * Gives a number that changes with every new picture, until the signal aborts. If the browser tells of no
 * picture at all, it is the clock of the video, which stops only when that is paused, not if the camera
 * sends nothing.
 */
function countPictures(video: HTMLVideoElement, signal: AbortSignal): () => number {
  if (!video.requestVideoFrameCallback) return () => video.currentTime;
  let count = 0;
  let next = video.requestVideoFrameCallback(function onPicture() {
    count++;
    next = video.requestVideoFrameCallback(onPicture);
  });
  signal.addEventListener("abort", () => video.cancelVideoFrameCallback(next), { once: true });
  return () => count || video.currentTime;
}

const visibilityChange = (signal: AbortSignal, ms?: number) =>
  waitFor({ on: document, name: "visibilitychange" }, signal, ms);

/** Says whether somebody sees the page, at the latest after `ms`. */
const untilVisible = async (signal: AbortSignal, ms?: number) => !document.hidden || (await visibilityChange(signal, ms));
