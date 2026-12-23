type Result = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: () => void;
  onresult: (event: {
    resultIndex: number;
    results: ArrayLike<Result>;
  }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
};
type Constructor = new () => Recognition;

type Events = {
  listening(): void;
  update(text: string): void;
  processing(): void;
  end(text: string, requested: boolean, error?: string): void;
};

export function createRecording(events: Events) {
  let engine: Recognition | undefined;
  let state: "idle" | "active" | "stopping" | "closed" = "idle";
  let timer: number | undefined;
  const segments: string[] = [];
  let finalized = 0;
  const transcript = () => segments.filter(Boolean).join(" ");

  function close(abort: boolean) {
    state = "closed";
    window.clearTimeout(timer);
    if (abort) {
      try {
        engine?.abort();
      } catch {
        /* The service may already have disconnected. */
      }
    }
  }
  function end(error?: string, abort = false) {
    if (state === "closed") return;
    const requested = state === "stopping";
    close(abort);
    events.end(transcript(), requested, error);
  }
  function finish() {
    if (state !== "active") return;
    state = "stopping";
    events.processing();
    window.clearTimeout(timer);
    // Some engines never dispatch end after stop.
    timer = window.setTimeout(() => end(undefined, true), 2000);
    try {
      engine?.stop();
    } catch {
      end(undefined, true);
    }
  }
  function start() {
    if (state !== "idle") return;
    state = "active";
    const browser = window as Window & {
      SpeechRecognition?: Constructor;
      webkitSpeechRecognition?: Constructor;
    };
    const Engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Engine) return end("unavailable");
    try {
      engine = new Engine();
      engine.lang = "en-US";
      engine.continuous = true;
      engine.interimResults = true;
      engine.onstart = () => {
        if (state === "active") events.listening();
      };
      engine.onresult = ({ results, resultIndex }) => {
        if (state === "closed") return;
        // Final results form an immutable prefix. The interim tail can shrink.
        segments.length = Math.max(finalized, results.length);
        for (
          let i = Math.max(finalized, resultIndex ?? 0);
          i < results.length;
          i++
        ) {
          segments[i] = results[i][0]?.transcript.trim() ?? "";
          if (results[i].isFinal) finalized = i + 1;
        }
        events.update(transcript());
      };
      engine.onend = () => end();
      engine.onerror = ({ error }) => end(error, true);
      timer = window.setTimeout(finish, 15000);
      engine.start();
    } catch {
      end("start-failed", true);
    }
  }
  function cancel() {
    if (state === "closed") return;
    close(true);
    segments.length = 0;
  }
  return { start, finish, cancel };
}
