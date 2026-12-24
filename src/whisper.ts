import { formats, maxBytes } from "./audio";
import type { Events } from "./speech";

export function recordingFormat() {
  if (
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === "undefined"
  )
    return;
  return formats.find((type) => MediaRecorder.isTypeSupported?.(type));
}

async function checkServer(signal: AbortSignal) {
  const response = await fetch("/api/transcribe", {
    cache: "no-store",
    signal,
  });
  const { status } = await response.json();
  if (response.ok && status === "available") return "";
  if (status === "local") return "Whisper is unavailable on this host.";
  if (status === "disabled") return "Whisper is disabled on this server.";
  if (status === "unconfigured") return "Whisper needs Cloudflare credentials.";
  return unavailable;
}

const unavailable = "Whisper unavailable. Reload to check again.";

export async function whisperAvailability(controller?: AbortController) {
  let timer: number | undefined;
  try {
    if (!controller || window.isSecureContext === false || !recordingFormat())
      return "Whisper needs microphone recording support in a secure browser.";
    // Settle even if the service ignores cancellation.
    const timeout = new Promise<string>((resolve) => {
      timer = window.setTimeout(() => {
        resolve(unavailable);
        controller.abort();
      }, 5000);
    });
    return await Promise.race([checkServer(controller.signal), timeout]);
  } catch {
    return unavailable;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

const errors: Record<number, string> = {
  400: "Empty recording. Speak after Listening appears.",
  401: "Check Cloudflare credentials and Workers AI permissions.",
  403: "Whisper request blocked. Try Browser or type below.",
  413: "Recording too large. Try a shorter set.",
  415: "Unsupported audio. Try Browser or type below.",
  422: "No usable transcript. Try again or type below.",
  429: "Request limit or free quota reached. Wait or use Browser.",
  503: "Whisper unavailable. Check server configuration.",
  504: "Transcription timed out. Try Browser or type below.",
};
const network = "Whisper failed. Check your connection or use Browser.";

export function microphoneError(error: unknown) {
  switch (error instanceof DOMException && error.name) {
    case "NotAllowedError":
      return "not-allowed";
    case "NotFoundError":
    case "NotReadableError":
      return "Microphone unavailable. Check your device or close other apps using it.";
    case "AbortError":
      return "Microphone request interrupted. Try again.";
    case "NotSupportedError":
      return errors[415];
    default:
      return "Cannot start recording. Check your microphone or use Browser.";
  }
}

export function createWhisperRecording(events: Events) {
  let state:
    "idle" | "starting" | "listening" | "stopping" | "uploading" | "closed" =
    "idle";
  let recorder: MediaRecorder | undefined;
  let stream: MediaStream | undefined;
  const chunks: Blob[] = [];
  const controller = new AbortController();
  let timer: number | undefined;
  let size = 0;

  function release() {
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
  }
  function cancel() {
    state = "closed";
    window.clearTimeout(timer);
    controller.abort();
    chunks.length = 0;
    release();
  }
  function end(error?: string, raw = "") {
    if (state === "closed") return;
    cancel();
    events.end({ raw, selected: raw }, true, error);
  }
  async function submit(type: string) {
    if (state !== "stopping") return;
    if (!size) return end(errors[400]);
    state = "uploading";
    const body = new Blob(chunks, { type });
    chunks.length = 0;
    try {
      const response = await fetch("/api/transcribe", {
        method: "POST",
        body,
        signal: controller.signal,
        cache: "no-store",
        redirect: "error",
        headers: { "X-Loud-Gains": "whisper" },
      });
      if (!response.ok) return end(errors[response.status] ?? network);
      const { text } = await response.json();
      if (typeof text !== "string" || !text.trim()) return end(errors[422]);
      end(undefined, text.trim());
    } catch {
      end(network);
    }
  }
  function finish() {
    if (state === "starting") return end(errors[400]);
    if (state !== "listening") return;
    state = "stopping";
    events.processing();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => end(errors[504]), 20000);
    try {
      recorder!.stop();
    } catch {
      end("Recording interrupted. Try again.");
    } finally {
      release();
    }
  }
  async function start() {
    if (state !== "idle") return;
    state = "starting";
    try {
      const mimeType = recordingFormat();
      if (!mimeType) return end(errors[415]);
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          noiseSuppression: { ideal: true },
          echoCancellation: { ideal: true },
          autoGainControl: { ideal: true },
        },
      });
      if (controller.signal.aborted) return release();
      recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = ({ data }) => {
        if (state !== "listening" && state !== "stopping") return;
        size += data.size;
        if (size > maxBytes) return end(errors[413]);
        if (data.size) chunks.push(data);
      };
      recorder.onerror = () =>
        end("Recording failed. Check microphone access.");
      recorder.onstop = () => {
        if (state === "listening")
          return end("Recording interrupted. Try again.");
        void submit(mimeType);
      };
      recorder.start();
      state = "listening";
      timer = window.setTimeout(finish, 15000);
      events.listening();
    } catch (error) {
      end(
        stream
          ? "Could not start the audio recorder. Try Browser or type below."
          : microphoneError(error),
      );
    }
  }
  return { start, finish, cancel };
}
