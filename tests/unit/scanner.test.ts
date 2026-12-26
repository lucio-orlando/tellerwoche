import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { openCamera } from "@/client/scanner/camera";
import { loadReader, settle, visiblePart } from "@/client/scanner/reader";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const mediaError = (name: string) => new DOMException("", name);

function fakeCamera(capabilities: object = {}) {
  const track = Object.assign(new EventTarget(), {
    readyState: "live",
    muted: false,
    stop: vi.fn(),
    getCapabilities: () => capabilities,
    applyConstraints: vi.fn(async (_constraints: object) => {}),
  });
  return { track, stream: { getVideoTracks: () => [track], getTracks: () => [track] } };
}

const answerWith = (getUserMedia: (constraints: MediaStreamConstraints) => Promise<unknown>) =>
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
const never = new AbortController().signal;

describe("the camera", () => {
  test.each([
    ["NotAllowedError", "refused"],
    ["SecurityError", "refused"],
    ["NotFoundError", "missing"],
    ["OverconstrainedError", "missing"],
    ["NotReadableError", "busy"],
    ["AbortError", "busy"],
  ])("answers %s with the problem '%s'", async (name, problem) => {
    answerWith(() => Promise.reject(mediaError(name)));
    await expect(openCamera(never)).rejects.toMatchObject({ problem });
  });

  test("does not exist on a page without encryption", async () => {
    vi.stubGlobal("navigator", {});
    await expect(openCamera(never)).rejects.toMatchObject({ problem: "insecure" });
  });

  test("is the one at the back, without sound", async () => {
    const getUserMedia = vi.fn(async () => fakeCamera().stream);
    answerWith(getUserMedia);
    await openCamera(never);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: expect.objectContaining({ facingMode: { ideal: "environment" } }),
    });
  });

  test("stops at once if nobody waits for it any more", async () => {
    const { track, stream } = fakeCamera();
    let allow = () => {};
    answerWith(() => new Promise((resolve) => (allow = () => resolve(stream))));
    const leaving = new AbortController();
    const opening = openCamera(leaving.signal);
    leaving.abort();
    allow();
    await expect(opening).rejects.toThrow("aborted");
    expect(track.stop).toHaveBeenCalledOnce();
  });

  test("is live until it ends or the phone takes the picture away", async () => {
    const { track, stream } = fakeCamera();
    answerWith(async () => stream);
    const camera = await openCamera(never);
    expect(camera.isLive()).toBe(true);
    track.muted = true;
    expect(camera.isLive()).toBe(false);
    track.muted = false;
    track.readyState = "ended";
    expect(camera.isLive()).toBe(false);
  });

  test("has a light only if it says so", async () => {
    answerWith(async () => fakeCamera().stream);
    expect((await openCamera(never)).setLight).toBeNull();
    const { track, stream } = fakeCamera({ torch: true });
    answerWith(async () => stream);
    await (await openCamera(never)).setLight!(true);
    expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] });
  });
});

describe("the download of the reader", () => {
  const FILE = expect.stringMatching(/zxing_reader\.wasm/);
  let logged: unknown[][];
  beforeEach(() => {
    logged = [];
    vi.spyOn(console, "error").mockImplementation((...parts) => void logged.push(parts));
  });

  test("ends after 30 seconds if nothing comes, and the next try asks again", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal("fetch", fetch);
    for (const times of [1, 2]) {
      const settled = vi.fn();
      const loading = expect(loadReader().finally(settled)).rejects.toMatchObject({ problem: "notLoaded" });
      await vi.advanceTimersByTimeAsync(29_000);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_000);
      await loading;
      expect(fetch).toHaveBeenCalledTimes(times);
      expect(logged).toHaveLength(times);
    }
    expect(logged[0]).toEqual([FILE, new Error("no answer within 30 s")]);
  });

  test.each([
    ["no connection", () => Promise.reject(new TypeError("Failed to fetch")), new TypeError("Failed to fetch")],
    ["an answer without it", async () => new Response("", { status: 503 }), new Error("status 503")],
  ])("fails with %s, and the console says why", async (_what, answer, reason) => {
    vi.stubGlobal("fetch", answer);
    await expect(loadReader()).rejects.toMatchObject({ problem: "notLoaded" });
    expect(logged).toEqual([[FILE, reason]]);
  });

  test("is not blamed for a reader that came but does not start", async () => {
    vi.stubGlobal("fetch", async () => new Response("no decoder"));
    const error = await loadReader().catch((error: unknown) => error);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toHaveProperty("problem");
  });
});

describe("the part of the picture that is read", () => {
  test("is what the screen shows of it", () => {
    // Upright video in a square: the top and bottom are cut off.
    expect(visiblePart({ width: 1080, height: 1920 }, { width: 360, height: 360 })).toEqual({
      x: 0, y: 420, width: 1080, height: 1080,
    });
    expect(visiblePart({ width: 1920, height: 1080 }, { width: 360, height: 360 })).toEqual({
      x: 420, y: 0, width: 1080, height: 1080,
    });
    expect(visiblePart({ width: 1280, height: 720 }, { width: 640, height: 360 })).toEqual({
      x: 0, y: 0, width: 1280, height: 720,
    });
  });

  test("is nothing without a picture or a screen", () => {
    expect(visiblePart({ width: 0, height: 0 }, { width: 360, height: 360 })).toBeNull();
    expect(visiblePart({ width: 1280, height: 720 }, { width: 0, height: 0 })).toBeNull();
  });
});

describe("the barcodes of one picture", () => {
  const barcode = (text: string, x = 0, y = 0, width = 400, height = 200, lines = 50) => ({ text, x, y, width, height, lines });
  const MILK = barcode("7610200337450");
  const RICE = barcode("4006381333931", 420);
  /** The reader often finds only a line of a code, near its upper edge. */
  const RIGHT = barcode("8180086437821", 270, 376, 540, 4, 78);
  const WRONG = barcode("0190896431221", 258, 417, 560, 228, 9);

  test("are sure if many lines confirm them, and doubtful if not", () => {
    expect(settle([MILK, RICE], [RICE])).toEqual([
      { text: RICE.text, isDoubtful: false },
      { text: MILK.text, isDoubtful: true },
    ]);
  });

  test("are what many lines say if one place has two numbers", () => {
    expect(settle([RIGHT, WRONG], [RIGHT])).toEqual([{ text: RIGHT.text, isDoubtful: false }]);
    expect(settle([WRONG], [RIGHT])).toEqual([{ text: RIGHT.text, isDoubtful: false }]);
  });

  test("are the one with far more lines if one place has two confirmed numbers", () => {
    expect(settle([RIGHT, WRONG], [RIGHT, WRONG])).toEqual([{ text: RIGHT.text, isDoubtful: false }]);
  });

  test("say nothing if one place has two numbers and many lines confirm neither", () => {
    expect(settle([RIGHT, WRONG, RICE], [RICE])).toEqual([{ text: RICE.text, isDoubtful: false }]);
  });

  test("may be two low ones close above each other, if many lines confirm both", () => {
    const [upper, lower] = [barcode("96385074", 0, 0, 200, 60, 10), barcode("40123455", 0, 80, 200, 60, 8)];
    expect(settle([upper, lower], [upper, lower])).toHaveLength(2);
  });

  test("come once, with and without zeros at the start", () => {
    const short = barcode("036000291452");
    const long = barcode("0036000291452", 0, 10);
    expect(settle([short, long, short], [])).toEqual([{ text: short.text, isDoubtful: true }]);
    expect(settle([short, long], [long])).toEqual([{ text: long.text, isDoubtful: false }]);
  });
});
