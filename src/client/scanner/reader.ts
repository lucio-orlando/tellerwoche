import type { ReadResult } from "zxing-wasm/reader";
import { ScannerError } from "./problem";

/** A code in a picture. It is doubtful if only few lines of it could be read, as blurred codes can be misread. */
export type Reading = { text: string; isDoubtful: boolean };

/** Reads all barcodes in the visible part of a video. */
export type Reader = (video: HTMLVideoElement) => Promise<Reading[]>;

type Size = { width: number; height: number };
type Box = Size & { x: number; y: number };
type Barcode = Box & { text: string; lines: number };
type Decode = (image: ImageData, minLineCount: number) => Promise<Barcode[]>;

/**
 * The decoder that belongs to the installed package, which would load it from a CDN. The build copies it
 * and puts its content into the name, so that no browser keeps an old one.
 */
const DECODER = new URL("zxing-wasm/reader/zxing_reader.wasm", import.meta.url).href;
/** Enough for its 1 MB with bad reception. */
const DOWNLOAD_MS = 30_000;

/** How many lines across a code have to agree. With few, small and turned codes are read, but also misread. */
const FEW_LINES = 2;
const MANY_LINES = 8;
/** A misread number sometimes has many lines as well, but the right one next to it has far more. Two real codes are alike. */
const FAR_MORE = 3;

let loading: Promise<Reader> | null = null;

/** Loads the reader once for all callers. After a failure, the next call tries again. */
export function loadReader(): Promise<Reader> {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function load(): Promise<Reader> {
  const [{ prepareZXingModule, readBarcodes }, wasmBinary] = await inTime(
    Promise.all([import("zxing-wasm/reader"), download(DECODER)]),
  );
  await prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
  return createReader(async (image, minLineCount) => {
    const results = await readBarcodes(image, { formats: ["EAN13", "EAN8", "UPCA"], minLineCount });
    return results.map(toBarcode);
  });
}

async function download(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`status ${response.status}`);
  return response.arrayBuffer();
}

/** Browsers wait for minutes until they give up a download. */
async function inTime<T>(downloads: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${DOWNLOAD_MS / 1000} s`)), DOWNLOAD_MS);
  });
  try {
    return await Promise.race([downloads, limit]);
  } catch (error) {
    console.error(`Loading the scanner with ${DECODER} failed:`, error);
    throw new ScannerError("notLoaded");
  } finally {
    clearTimeout(timer);
  }
}

function createReader(decode: Decode): Reader {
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
    const image = context.getImageData(0, 0, width, height);
    const found = await decode(image, FEW_LINES);
    return found.length > 0 ? settle(found, await decode(image, MANY_LINES)) : [];
  };
}

/** What `object-fit: cover` shows of a picture. Nobody expects the rest to be read, and it would cost time. */
export function visiblePart(picture: Size, screen: Size): Box | null {
  if (!picture.width || !picture.height || !screen.width || !screen.height) return null;
  const scale = Math.max(screen.width / picture.width, screen.height / picture.height);
  const width = Math.min(picture.width, Math.round(screen.width / scale));
  const height = Math.min(picture.height, Math.round(screen.height / scale));
  return { x: Math.floor((picture.width - width) / 2), y: Math.floor((picture.height - height) / 2), width, height };
}

/**
 * Compares what few lines found with what many lines confirm. In a blurred code, a few lines sometimes give
 * another number whose check digit is right by chance. If one place has two numbers, only a confirmed one
 * stays. If both are confirmed, they are two low codes close to each other, unless one has far more lines.
 */
export function settle(found: Barcode[], confirmed: Barcode[]): Reading[] {
  const rivalsOf = (one: Barcode, all: Barcode[]) =>
    all.filter((other) => plain(other) !== plain(one) && isSamePlace(one, other));
  const isConfirmed = (one: Barcode) => confirmed.some((other) => plain(other) === plain(one));
  const sure = confirmed.filter((one) => rivalsOf(one, confirmed).every(({ lines }) => lines < FAR_MORE * one.lines));
  const doubtful = found.filter((one) => !isConfirmed(one) && rivalsOf(one, [...found, ...confirmed]).length === 0);

  const readings = new Map<string, Reading>();
  for (const one of sure) readings.set(plain(one), { text: one.text, isDoubtful: false });
  for (const one of doubtful) readings.set(plain(one), { text: one.text, isDoubtful: true });
  return [...readings.values()];
}

/** Decoders differ in how many zeros they put before a number. */
const plain = ({ text }: Barcode) => text.padStart(13, "0");

/** By the distance of the middles, as the decoder finds a whole code or only one line of it. */
function isSamePlace(one: Barcode, other: Barcode): boolean {
  const distance = Math.hypot(
    one.x + one.width / 2 - other.x - other.width / 2,
    one.y + one.height / 2 - other.y - other.height / 2,
  );
  return distance < Math.max(one.width, one.height, other.width, other.height) / 2;
}

function toBarcode({ text, lineCount, position }: ReadResult): Barcode {
  const corners = [position.topLeft, position.topRight, position.bottomRight, position.bottomLeft];
  const x = Math.min(...corners.map((corner) => corner.x));
  const y = Math.min(...corners.map((corner) => corner.y));
  const width = Math.max(...corners.map((corner) => corner.x)) - x;
  const height = Math.max(...corners.map((corner) => corner.y)) - y;
  return { text, x, y, width, height, lines: lineCount };
}
