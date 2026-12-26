import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Reading } from "@/client/scanner/reader";
import { type Progress, scan } from "@/client/scanner/scan";

const loadReader = vi.hoisted(() => vi.fn());
vi.mock("@/client/scanner/reader", () => ({ loadReader }));

const MILK: Reading[] = [{ text: "7610200337450", isDoubtful: false }];

/** A page whose camera gives 24 pictures a second while the video plays. */
function fakePage() {
  const page = Object.assign(new EventTarget(), { hidden: false });
  const tracks: { readyState: string; muted: boolean; stop(): void }[] = [];
  const openedAt = performance.now();
  const video = new (class extends EventTarget {
    paused = true;
    muted = false;
    srcObject: unknown = null;
    frozenAt: number | null = null;
    get currentTime() {
      return this.frozenAt ?? Math.floor(((performance.now() - openedAt) / 1000) * 24) / 24;
    }
    async play() {
      this.paused = false;
      setTimeout(() => this.srcObject && this.dispatchEvent(new Event("loadeddata")), 100);
    }
  })();
  const getUserMedia = vi.fn(async () => {
    const track = { readyState: "live", muted: false, stop: () => void (track.readyState = "ended") };
    tracks.push(track);
    return { getVideoTracks: () => [track], getTracks: () => [track] };
  });
  const setHidden = (hidden: boolean) => {
    page.hidden = hidden;
    page.dispatchEvent(new Event("visibilitychange"));
  };
  return { page, video, getUserMedia, setHidden, cameras: () => tracks.map(({ readyState }) => readyState) };
}

let fake: ReturnType<typeof fakePage>;
let permission: { query: () => Promise<{ state: string }> } | undefined;
let leaving: AbortController;
let progress: Progress["name"][];
let read: ReturnType<typeof vi.fn<() => Promise<Reading[]>>>;
let ended: unknown;

beforeEach(() => {
  vi.useFakeTimers();
  fake = fakePage();
  permission = undefined;
  leaving = new AbortController();
  progress = [];
  ended = null;
  read = vi.fn(async () => MILK);
  loadReader.mockReset().mockResolvedValue(read);
  vi.stubGlobal("document", fake.page);
});
afterEach(async () => {
  leaving.abort();
  await vi.advanceTimersByTimeAsync(0);
  expect(fake.cameras()).not.toContain("live");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
function start() {
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: fake.getUserMedia }, permissions: permission });
  scan(fake.video as unknown as HTMLVideoElement, {
    signal: leaving.signal,
    onProgress: ({ name }) => name !== progress.at(-1) && progress.push(name),
    onRead: () => {},
  }).catch((error: unknown) => (ended = error));
}

describe("a hidden page", () => {
  test("keeps the camera for ten seconds, and gets it again afterwards", async () => {
    start();
    await pass(4_000);
    fake.setHidden(true);
    await pass(9_900);
    expect(fake.cameras()).toEqual(["live"]);
    await pass(200);
    expect(fake.cameras()).toEqual(["ended"]);
    await pass(60_000);
    fake.setHidden(false);
    await pass(500);
    expect(fake.cameras()).toEqual(["ended", "live"]);
    expect(progress.at(-1)).toBe("reading");
  });

  test("lets the camera go also while the reader is still being loaded", async () => {
    let arrive = (_read: typeof read) => {};
    loadReader.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    start();
    await pass(1_000);
    expect(progress.at(-1)).toBe("loading");
    fake.setHidden(true);
    await pass(10_100);
    expect(fake.cameras()).toEqual(["ended"]);
    fake.setHidden(false);
    await pass(500);
    expect(fake.cameras()).toEqual(["ended", "live"]);
    arrive(read);
    await pass(500);
    expect(progress.at(-1)).toBe("reading");
    expect(ended).toBeNull();
  });

  test("lets the camera go also if somebody allows it only then", async () => {
    let allow = () => {};
    const open = fake.getUserMedia.getMockImplementation()!;
    fake.getUserMedia.mockImplementationOnce(() => new Promise((resolve) => (allow = () => resolve(open()))));
    start();
    await pass(2_000);
    fake.setHidden(true);
    await pass(20_000);
    allow();
    await pass(10_100);
    expect(fake.cameras()).toEqual(["ended"]);
    expect(ended).toBeNull();
  });

  test("keeps the camera if it comes back in time, however often", async () => {
    start();
    await pass(4_000);
    for (let i = 0; i < 5; i++) {
      fake.setHidden(true);
      await pass(6_000);
      fake.setHidden(false);
      await pass(500);
    }
    expect(fake.cameras()).toEqual(["live"]);
  });
});

describe("a picture that stands still", () => {
  test.each([
    ["the video was paused", () => void Object.assign(fake.video, { paused: true, frozenAt: fake.video.currentTime })],
    ["no new pictures come", () => void (fake.video.frozenAt = fake.video.currentTime)],
  ])("opens the camera again if %s", async (_why, freeze) => {
    start();
    await pass(4_000);
    freeze();
    await pass(300);
    read.mockClear();
    await pass(1_000);
    // One picture must not count as two.
    expect(read).not.toHaveBeenCalled();
    expect(fake.cameras()).toEqual(["live"]);
    await pass(300);
    fake.video.frozenAt = null;
    await pass(500);
    expect(fake.cameras()).toEqual(["ended", "live"]);
    expect(progress.at(-1)).toBe("reading");
    expect(ended).toBeNull();
  });

  test("is no reason to give up while the page is hidden", async () => {
    start();
    await pass(4_000);
    fake.setHidden(true);
    fake.video.frozenAt = fake.video.currentTime;
    await pass(9_000);
    fake.setHidden(false);
    fake.video.frozenAt = null;
    await pass(2_000);
    expect(fake.cameras()).toEqual(["live"]);
  });
});

describe("the question for the camera", () => {
  const wait = () => fake.getUserMedia.mockImplementation(() => new Promise(() => {}));

  test("is only mentioned after a second without an answer", async () => {
    wait();
    start();
    await pass(900);
    expect(progress).toEqual(["loading"]);
    await pass(200);
    expect(progress).toEqual(["loading", "asking"]);
  });

  test("is not mentioned if the browser says that the camera is allowed already", async () => {
    permission = { query: async () => ({ state: "granted" }) };
    wait();
    start();
    await pass(5_000);
    expect(progress).toEqual(["loading"]);
  });

  test("is mentioned if the browser does not tell", async () => {
    permission = { query: () => Promise.reject(new TypeError("camera is unknown")) };
    wait();
    start();
    await pass(1_100);
    expect(progress).toEqual(["loading", "asking"]);
  });

  test("is gone with a quick answer", async () => {
    start();
    await pass(5_000);
    expect(progress).toEqual(["loading", "reading"]);
  });
});

test("a reader that cannot be loaded ends the scan and the camera", async () => {
  loadReader.mockRejectedValue(new Error("no reader"));
  start();
  await pass(1_000);
  expect(ended).toEqual(new Error("no reader"));
  expect(fake.cameras()).toEqual(["ended"]);
});
