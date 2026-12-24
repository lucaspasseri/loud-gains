import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createWhisperRecording, recordingFormat } from "./whisper";
import { maxBytes } from "./audio";

const stop = vi.fn();
const stream = { getTracks: () => [{ stop }] };
const getUserMedia = vi.fn();
const upload = vi.fn();
const events = {
  listening: vi.fn(),
  processing: vi.fn(),
  update: vi.fn(),
  end: vi.fn(),
};
const device: { recorder?: Recorder } = {};
class Recorder {
  static isTypeSupported = (type: string) => type === "audio/mp4";
  ondataavailable!: (event: { data: Blob }) => void;
  onstop!: () => void;
  start() {
    device.recorder = this;
  }
  stop() {}
  complete(size = 8) {
    this.ondataavailable({ data: new Blob([new Uint8Array(size)]) });
    this.onstop();
  }
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: getUserMedia.mockResolvedValue(stream) },
  });
  vi.stubGlobal("MediaRecorder", Recorder);
  vi.stubGlobal("fetch", upload.mockReset());
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
test("prefers Opus, accepts MP4 and detects unavailable recording APIs", () => {
  expect(recordingFormat()).toBe("audio/mp4");
  vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
  expect(recordingFormat()).toBe("audio/webm;codecs=opus");
  vi.stubGlobal("MediaRecorder", undefined);
  expect(recordingFormat()).toBeUndefined();
});
test("auto-stop at 15 seconds and duplicate events submit exactly once", async () => {
  upload.mockResolvedValue(Response.json({ text: "Curl 7.5 kg 12 reps" }));
  const session = createWhisperRecording(events);
  await session.start();
  await session.start();
  vi.advanceTimersByTime(15000);
  session.finish();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(events.processing).toHaveBeenCalledTimes(1);
  device.recorder!.complete();
  device.recorder!.complete();
  await vi.advanceTimersByTimeAsync(1);
  expect(upload).toHaveBeenCalledTimes(1);
  expect(upload.mock.calls[0][1].body.type).toBe("audio/mp4");
  expect(events.end).toHaveBeenCalledWith(
    { raw: "Curl 7.5 kg 12 reps", selected: "Curl 7.5 kg 12 reps" },
    true,
    undefined,
  );
  expect(vi.getTimerCount()).toBe(0);
});
test.each(["finish", "cancel"] as const)(
  "late permission after %s releases tracks without uploading",
  async (action) => {
    const session = createWhisperRecording(events);
    const pending = session.start();
    session[action]();
    await pending;
    expect(stop).toHaveBeenCalledOnce();
    expect(events.listening).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  },
);
test("permission denied explains recovery", async () => {
  getUserMedia.mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
  await createWhisperRecording(events).start();
  expect(events.end.mock.calls[0][2]).toBe("not-allowed");
});
test.each([0, maxBytes + 1])("rejects recording of %i bytes", async (size) => {
  const session = createWhisperRecording(events);
  await session.start();
  session.finish();
  device.recorder!.complete(size);
  expect(events.end).toHaveBeenCalledOnce();
  expect(upload).not.toHaveBeenCalled();
  expect(stop).toHaveBeenCalledOnce();
});
test("cancel ignores queued data and stop", async () => {
  const session = createWhisperRecording(events);
  await session.start();
  session.cancel();
  device.recorder!.complete();
  expect(stop).toHaveBeenCalledOnce();
  expect(upload).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
test.each(["cancel", "timeout"])(
  "%s aborts upload and suppresses late text",
  async (mode) => {
    const pending = Promise.withResolvers<Response>();
    upload.mockReturnValue(pending.promise);
    const session = createWhisperRecording(events);
    await session.start();
    session.finish();
    device.recorder!.complete();
    if (mode === "cancel") session.cancel();
    else vi.advanceTimersByTime(20000);
    expect(upload.mock.calls[0][1].signal.aborted).toBe(true);
    pending.resolve(Response.json({ text: "late" }));
    await vi.advanceTimersByTimeAsync(1);
    expect(events.end).toHaveBeenCalledTimes(mode === "cancel" ? 0 : 1);
    if (mode === "timeout")
      expect(events.end.mock.calls[0][2]).toMatch(/timed out/);
  },
);

test.each([
  ["NotFoundError", /unavailable/],
  ["NotReadableError", /unavailable/],
  ["AbortError", /interrupted/],
  ["NotSupportedError", /Unsupported/],
] as const)(
  "distinguishes %s from permission denial",
  async (name, message) => {
    getUserMedia.mockRejectedValueOnce(new DOMException("", name));
    await createWhisperRecording(events).start();
    expect(events.end.mock.calls[0][2]).toMatch(message);
    expect(upload).not.toHaveBeenCalled();
  },
);
