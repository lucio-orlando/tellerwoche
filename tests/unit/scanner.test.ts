import { afterEach, describe, expect, test, vi } from "vitest";
import { openCamera } from "@/client/scanner/camera";
import { clearTexts, visiblePart } from "@/client/scanner/reader";
import { problemOf } from "@/client/scanner/typed-number";

afterEach(() => vi.unstubAllGlobals());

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
  const barcode = (rawValue: string, x: number, y: number, width = 400, height = 200) => ({
    rawValue,
    boundingBox: { x, y, width, height },
  });

  test("count each on its own, also side by side and above each other", () => {
    const picture = [barcode("7610200337450", 0, 0), barcode("4006381333931", 420, 0), barcode("96385074", 0, 260)];
    expect(clearTexts(picture)).toEqual(["7610200337450", "4006381333931", "96385074"]);
  });

  test("say nothing if one place has two numbers, as a blurred code does", () => {
    // The reader often finds only a line of the code, near its upper edge.
    const picture = [barcode("7180421590922", 270, 376, 540, 4), barcode("0100327590922", 258, 417, 560, 228)];
    expect(clearTexts([...picture, barcode("96385074", 0, 1000)])).toEqual(["96385074"]);
  });

  test("are the same with and without zeros at the start", () => {
    const picture = [barcode("036000291452", 0, 0), barcode("0036000291452", 0, 10), barcode("036000291452", 0, 90)];
    expect(clearTexts(picture)).toHaveLength(3);
  });
});

describe("a typed number", () => {
  test.each([
    ["7610200337450", null],
    ["7 610200 337450", null],
    [" 9638 5074 ", null],
    ["036000291452", null],
    ["2100000012343", null],
    ["", "incomplete"],
    ["761020033745", "mistyped"],
    ["76102003374", "incomplete"],
    ["76102003374500", "incomplete"],
    ["7610200337451", "mistyped"],
    ["96385075", "mistyped"],
    ["Milch", "incomplete"],
    ["00000000", "mistyped"],
  ])("%s: %s", (typed, problem) => {
    expect(problemOf(typed)).toBe(problem);
  });
});
