import { interpret, recognitionKey, schema } from "./set";

type Result = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type Recognition = {
  lang: string;
  maxAlternatives?: number;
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

export type Events = {
  listening(): void;
  update(text: string): void;
  processing(): void;
  end(
    result: { raw: string; selected: string },
    requested: boolean,
    error?: string,
  ): void;
};

function selectTranscript(segments: string[][]) {
  const first = segments.map((part) => part[0]);
  const original = first.filter(Boolean).join(" ");
  if (
    segments.every((part) => part.length === 1) ||
    schema.safeParse(interpret(original, "speech")).success
  )
    return original;

  const key = recognitionKey(original);
  let selected: string | undefined;
  for (const [index, part] of segments.entries()) {
    for (const alternative of part.slice(1)) {
      // Always start from the original, never from another candidate.
      const words = first.slice();
      words[index] = alternative;
      const candidate = words.filter(Boolean).join(" ");
      if (recognitionKey(candidate) !== key) return original;
      if (!selected && schema.safeParse(interpret(candidate, "speech")).success)
        selected = candidate;
    }
  }
  return selected ?? original;
}

export function createRecording(events: Events) {
  let engine: Recognition | undefined;
  let state: "idle" | "active" | "stopping" | "closed" = "idle";
  let timer: number | undefined;
  const segments: string[][] = [];
  let finalized = 0;
  const transcript = () =>
    segments
      .map((part) => part[0])
      .filter(Boolean)
      .join(" ");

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
    const raw = transcript();
    events.end(
      {
        raw,
        selected:
          error || finalized !== segments.length
            ? raw
            : selectTranscript(segments),
      },
      requested,
      error,
    );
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
      engine.lang = navigator.language?.startsWith("pt") ? "pt-BR" : "en-US";
      engine.continuous = true;
      engine.interimResults = true;
      try {
        engine.maxAlternatives = 3;
      } catch {
        // Some implementations only support their default result count.
      }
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
          segments[i] = Array.from(results[i], (choice) =>
            choice.transcript.trim(),
          );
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
