import { ScannerError } from "./problem";

/** The texts of all barcodes in the visible part of a video. */
export type Reader = (video: HTMLVideoElement) => Promise<string[]>;

type Size = { width: number; height: number };
type Barcode = { rawValue: string; boundingBox: Size & { x: number; y: number } };

/**
 * The decoder that belongs to the installed package, which would load it from a CDN. The build copies it
 * and puts its content into the name, so that no browser keeps an old one.
 */
const DECODER = new URL("zxing-wasm/reader/zxing_reader.wasm", import.meta.url).href;

/** Loads the reader when it is needed. If that fails, the next call tries again. */
export async function loadReader(): Promise<Reader> {
  try {
    const { BarcodeDetector, prepareZXingModule, purgeZXingModule } = await import("barcode-detector/ponyfill");
    const decoder = prepareZXingModule({ overrides: { locateFile: () => DECODER }, fireImmediately: true });
    // The package would keep the failure.
    await decoder.catch((error) => {
      purgeZXingModule();
      throw error;
    });
    return createReader(new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a"] }));
  } catch (error) {
    console.error("The barcode reader did not load:", error);
    throw new ScannerError("notLoaded");
  }
}

function createReader(detector: { detect(image: ImageData): Promise<Barcode[]> }): Reader {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  return async (video) => {
    const part = visiblePart(
      { width: video.videoWidth, height: video.videoHeight },
      { width: video.clientWidth, height: video.clientHeight },
    );
    if (!part) return [];
    const { x, y, width, height } = part;
    // Setting the size also empties the canvas, so only when it changes.
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    context.drawImage(video, x, y, width, height, 0, 0, width, height);
    return clearTexts(await detector.detect(context.getImageData(0, 0, width, height)));
  };
}

/** What `object-fit: cover` shows of a picture. Nobody expects the rest to be read, and it would cost time. */
export function visiblePart(picture: Size, screen: Size): (Size & { x: number; y: number }) | null {
  if (!picture.width || !picture.height || !screen.width || !screen.height) return null;
  const scale = Math.max(screen.width / picture.width, screen.height / picture.height);
  const width = Math.min(picture.width, Math.round(screen.width / scale));
  const height = Math.min(picture.height, Math.round(screen.height / scale));
  return { x: Math.floor((picture.width - width) / 2), y: Math.floor((picture.height - height) / 2), width, height };
}

/**
 * The texts without those that contradict each other. In a blurred code, the reader sometimes finds another
 * number whose check digit is right by chance, often next to the true one.
 */
export function clearTexts(barcodes: Barcode[]): string[] {
  const isContradicted = (one: Barcode) =>
    barcodes.some((other) => plain(other) !== plain(one) && distance(one, other) < widest(one, other) / 2);
  return barcodes.filter((barcode) => !isContradicted(barcode)).map(({ rawValue }) => rawValue);
}

/** Scanners differ in how many zeros they put before a number. */
const plain = ({ rawValue }: Barcode) => rawValue.padStart(13, "0");

const widest = (one: Barcode, other: Barcode) =>
  Math.max(...[one, other].flatMap(({ boundingBox: { width, height } }) => [width, height]));

/** Between the middles. The reader may find a whole code or only one line of it. */
function distance({ boundingBox: a }: Barcode, { boundingBox: b }: Barcode): number {
  return Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2);
}
