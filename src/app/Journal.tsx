"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  CircleHelp,
  Dumbbell,
  Keyboard,
  Mic,
  Square,
  Undo2,
  X,
} from "lucide-react";
import { interpret, schema, exerciseKey, type Draft } from "../set";
import { createWhisperRecording, whisperAvailability } from "../whisper";
import { createRecording } from "../speech";
import {
  active,
  Conflict,
  localWorkouts,
  type Change,
  type JournalData,
} from "../workouts";
import MicrophoneHelp from "./MicrophoneHelp";
import Progress from "./Progress";
import { achievement } from "../progress";
import s from "./journal.module.css";

const preferenceKey = "loud-gains.engine";
const HOLD_MS = 300;
const pressTime = () => performance.now();
const example = "“Bench press, 60 kilos, 10 reps.”";

function Wave() {
  return (
    <svg
      className={s.wave}
      viewBox="0 0 720 160"
      preserveAspectRatio="none"
      aria-hidden
    >
      {Array.from({ length: 121 }, (_, i) => {
        const x = Math.abs(i - 60);
        const h = Math.round(
          2 +
            (11 +
              43 * Math.sin(x * 0.188) ** 4 +
              12 * Math.cos(x * 0.37) ** 2) *
              (0.45 + 0.55 * Math.cos(i * 4) ** 2) *
              Math.min(1, (61 - x) / 17),
        );
        return (
          <path
            key={i}
            d={`M${6 * i} ${80 - h}v${2 * h}`}
            stroke={x < 25 ? "#ba9aff" : "#9267ff"}
            strokeWidth="3"
            opacity={x < 14 ? 0 : Math.min(1, (61 - x) / 27)}
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}

function ReviewLatency({
  stopped,
  engine,
}: {
  stopped: number;
  engine: string;
}) {
  const [ms, setMs] = useState<number>();
  const measure = useCallback(
    (node: HTMLElement | null) => {
      if (node) setMs(Math.round(performance.now() - stopped));
    },
    [stopped],
  );
  return (
    <small ref={measure}>
      {engine} · Stop to review {ms} ms
    </small>
  );
}

function PastProgress({ data }: { data: JournalData }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className={s.finish}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide progress" : "View past progress"}
      </button>
      {open && <Progress data={data} />}
    </>
  );
}

export default function Journal() {
  const [data, setData] = useState<JournalData>();
  const [badge, setBadge] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [warning, setWarning] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    localWorkouts.load().then(
      (value) => {
        if (live) {
          setData(value);
          setWarning("");
        }
      },
      () => {
        if (live)
          setWarning(
            "Unable to open workout storage. Your text is unsaved. Check browser permissions and free space, then retry.",
          );
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  const names = new Map(data?.exercises.map((e) => [e.id, e.name]));
  const sets = data ? (active(data)?.sets ?? []) : [];
  const history =
    data?.workouts.filter((w) => w.finishedAt !== undefined).reverse() ?? [];

  const firstVisit = !sets.length && !history.length;
  const readyHeading = firstVisit
    ? "Log your lifts by voice"
    : sets.length
      ? "Log another set"
      : "Start a new workout";
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  type Engine = "Browser" | "Whisper";
  const [preferred, setPreferred] = useState<Engine>("Whisper");
  const [browser, setBrowser] = useState<boolean>();
  const starting = browser === undefined;
  const [unavailable, setUnavailable] = useState("Checking Whisper…");
  const [used, setUsed] = useState<Engine>("Browser");
  const [stoppedAt, setStoppedAt] = useState<number>();
  const checking = unavailable === "Checking Whisper…";
  const engine: Engine =
    preferred === "Whisper" && !unavailable ? "Whisper" : "Browser";
  const voiceReady = engine === "Whisper" || browser === true;
  useEffect(() => {
    let live = true;
    const check =
      typeof AbortController === "function" ? new AbortController() : undefined;
    Promise.resolve().then(() => {
      if (!live) return;
      // Keep text typed into the server-rendered input before hydration.
      if (input.current?.value) setText(input.current.value);
      setBrowser(
        ["SpeechRecognition", "webkitSpeechRecognition"].some(
          (key) => typeof Reflect.get(window, key) === "function",
        ),
      );
      try {
        if (localStorage.getItem(preferenceKey) === "Browser")
          setPreferred("Browser");
      } catch {
        /* Use the default for this session. */
      }
    });
    whisperAvailability(check).then((message) => {
      if (live) setUnavailable(message);
    });
    return () => {
      live = false;
      check?.abort();
    };
  }, []);
  const [draft, setDraft] = useState<Draft>();
  const [phase, setPhase] = useState<
    "Ready" | "Starting" | "Listening" | "Processing"
  >("Ready");
  const [blocked, setBlocked] = useState(false);
  const [showMicHelp, setShowMicHelp] = useState(false);
  const [checked, setChecked] = useState(false);
  const mic = useRef<HTMLButtonElement>(null);
  const helpClick = useRef(false);
  function openMicHelp(button: HTMLButtonElement) {
    button.focus();
    setShowMicHelp(true);
  }
  const [error, setError] = useState("");
  const recording = useRef<ReturnType<typeof createRecording> | undefined>(
    undefined,
  );
  const [holding, setHolding] = useState(false);
  const press = useRef<
    { id: number | string; started: number; timer: number } | undefined
  >(undefined);
  function resetPress() {
    window.clearTimeout(press.current?.timer);
    press.current = undefined;
    setHolding(false);
  }
  function begin(id: number | string) {
    if (press.current || busy) return;
    if (recording.current) return recording.current.finish();
    press.current = {
      id,
      started: pressTime(),
      timer: window.setTimeout(() => setHolding(true), HOLD_MS),
    };
    record(text.trim());
  }
  function release(id: number | string, cancelled = false) {
    if (press.current?.id !== id) return;
    const held = pressTime() - press.current.started >= HOLD_MS;
    resetPress();
    if (cancelled) cancel();
    else if (held) recording.current?.finish();
  }
  const reviewTimer = useRef<number | undefined>(undefined);
  const locked = useRef(false);

  const help = useRef<HTMLDialogElement>(null);
  const listening = phase === "Listening" || phase === "Starting";
  const busy = phase === "Processing";
  useEffect(
    () => () => {
      recording.current?.cancel();
      window.clearTimeout(press.current?.timer);
      window.clearTimeout(reviewTimer.current);
    },
    [],
  );
  function review(value: string, draft = interpret(value), stopped?: number) {
    setStoppedAt(stopped);
    setError("");
    setPhase("Ready");
    setText(value);
    setDraft(draft);
  }
  const beforeCapture = useRef("");
  function record(prefix = "", source: Engine = engine) {
    if (recording.current || reviewTimer.current !== undefined) return;
    setError("");
    setChecked(false);
    beforeCapture.current = text;
    setText(prefix);
    setUsed(source);
    setPhase("Starting");
    const combine = (value: string) =>
      [prefix, value].filter(Boolean).join(" ");
    let stopped: number | undefined;
    const create =
      source === "Whisper" ? createWhisperRecording : createRecording;
    const session = create({
      listening: () => setPhase("Listening"),
      update: (value) => setText(combine(value)),
      processing: () => {
        stopped = performance.now();
        resetPress();
        setPhase("Processing");
      },
      end({ raw, selected }, requested, reason) {
        resetPress();
        recording.current = undefined;
        if (reason === "not-allowed") {
          setText(beforeCapture.current);
          setPhase("Ready");
          setBlocked(true);
          return;
        }
        const full = combine(raw);
        const draft = interpret(combine(selected), "speech");
        setText(full);
        if (
          reason ||
          !raw ||
          (!requested && !schema.safeParse(draft).success)
        ) {
          setPhase("Ready");
          setError(
            source === "Whisper" && reason
              ? reason
              : reason === "unavailable"
                ? "Speech recognition is unavailable in this browser. Type your set below."
                : reason === "service-not-allowed"
                  ? "Microphone or speech access denied. Check permissions or type below."
                  : reason && reason !== "no-speech"
                    ? "Speech recognition failed. Check your microphone and connection or type below."
                    : !raw
                      ? "No speech detected. Try again or type your set."
                      : "Recording interrupted. Continue speaking or edit your transcript.",
          );
          return;
        }
        setPhase("Processing");
        reviewTimer.current = window.setTimeout(() => {
          reviewTimer.current = undefined;
          review(full, draft, stopped);
        }, 150);
      },
    });
    recording.current = session;
    session.start();
  }
  function cancel() {
    window.clearTimeout(reviewTimer.current);
    reviewTimer.current = undefined;
    resetPress();
    recording.current?.cancel();
    recording.current = undefined;
    setText(beforeCapture.current);
    setPhase("Ready");
  }
  const resume = Boolean(error && text.trim());
  function micStatus() {
    if (starting) return "Starting Loud Gains…";
    if (blocked) return "Microphone blocked";
    if (error) return resume ? "Interrupted" : "Error";
    if (saving) return "Saving…";
    if (!voiceReady)
      return checking ? "Checking Whisper…" : "Voice unavailable";
    return phase;
  }
  const result = draft && schema.safeParse(draft);
  const number =
    1 +
    sets.filter((set) => set.exerciseId === exerciseKey(draft?.exercise ?? ""))
      .length;
  async function save(change: Change) {
    if (!data || locked.current) return;
    locked.current = true;
    setSaving(true);
    setWarning("");
    try {
      const next = await localWorkouts.save(data.revision, change);
      setData(next);
      setBadge(
        change.kind === "confirm"
          ? achievement(data, active(next)!.sets.at(-1)!)
          : undefined,
      );
      if (change.kind === "confirm") {
        setText("");
        setDraft(undefined);
      }
      if (change.kind === "finish") {
        setError("");
        setText("");
        setStoppedAt(undefined);
      }
      setPhase("Ready");
    } catch (error) {
      if (error instanceof Conflict) {
        setBadge(undefined);
        setWarning(
          "Workout changed elsewhere. Changes not saved. Check the updated log and retry.",
        );
        try {
          setData(await localWorkouts.load());
        } catch {
          setWarning(
            "Changes not saved. Could not refresh the log. Check storage and retry.",
          );
        }
      } else
        setWarning(
          "Changes not saved. Check available storage and retry before leaving.",
        );
    } finally {
      locked.current = false;
      setSaving(false);
    }
  }
  function rows(items: typeof sets, current = false) {
    const counts = new Map<string, number>();
    const rows = items.map(
      ({ exerciseId, id, load, unit, reps, rpe }, index) => {
        const n = (counts.get(exerciseId) ?? 0) + 1;
        counts.set(exerciseId, n);
        return (
          <div key={id} className={s.row}>
            <div>
              <strong>{names.get(exerciseId)}</strong>
              <p>
                Set {n} · {load} {unit} × {reps} reps {rpe && `· RPE ${rpe}`}
              </p>
            </div>
            {current &&
              index === items.length - 1 &&
              !draft &&
              !listening &&
              !busy && (
                <button
                  disabled={saving}
                  className={s.link}
                  onClick={() => save({ kind: "undo" })}
                >
                  <Undo2 size={16} /> Undo
                </button>
              )}
          </div>
        );
      },
    );
    return current ? rows.reverse() : rows;
  }
  function field(name: Exclude<keyof Draft, "ambiguous">) {
    return {
      value: draft?.[name] ?? "",
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
      ) => {
        if (draft)
          setDraft({
            ...draft,
            [name]: e.target.value,
            ambiguous: draft.ambiguous === name ? undefined : draft.ambiguous,
          });
      },
    };
  }
  return (
    <>
      {warning && (
        <div role="alert" className={s.notice}>
          {warning}
          {!data && (
            <button
              onClick={() => {
                setWarning("");
                retry((n) => n + 1);
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}
      {draft ? (
        <form
          className={s.review}
          inert={saving}
          onSubmit={(e) => {
            e.preventDefault();
            if (result?.success) save({ kind: "confirm", entry: result.data });
          }}
        >
          <h2>Review set {data && <span>Set {number}</span>}</h2>
          {stoppedAt !== undefined && (
            <ReviewLatency stopped={stoppedAt} engine={used} />
          )}
          <blockquote>“{text}”</blockquote>
          <button
            type="button"
            className={s.link}
            onClick={() => setDraft(undefined)}
          >
            Edit transcript
          </button>
          <label>
            Exercise
            <input autoFocus {...field("exercise")} />
          </label>
          <div className={s.grid}>
            <label>
              Load
              <input inputMode="decimal" {...field("load")} />
            </label>
            <label>
              Unit
              <select {...field("unit")}>
                <option>kg</option>
                <option>lb</option>
              </select>
            </label>
            <label>
              Reps
              <input inputMode="numeric" {...field("reps")} />
            </label>
            <label>
              RPE (optional)
              <input inputMode="decimal" placeholder="1–10" {...field("rpe")} />
            </label>
          </div>
          {result && !result.success && (
            <small role="alert">
              {draft.ambiguous && "Unclear " + draft.ambiguous + ". "}
              Check{" "}
              {result.error.issues.map((issue) => issue.path[0]).join(", ")}.
              Use an exercise name, positive load, whole reps and optional RPE
              from 1 to 10 in half steps.
            </small>
          )}
          <div className={s.actions}>
            <button
              type="button"
              onClick={() => {
                setDraft(undefined);
                setText("");
              }}
            >
              Discard
            </button>
            <button disabled={!data || !result?.success}>
              <Check size={19} />
              {saving ? "Saving…" : "Confirm set"}
            </button>
          </div>
        </form>
      ) : (
        <section className={s.recorder} data-active={listening}>
          <div className={s.top}>
            <span role="status">
              {voiceReady && !blocked && !error && <i />}
              {micStatus()}
            </span>
            <button
              disabled={starting}
              aria-label="How to log a set"
              onClick={() => help.current?.showModal()}
            >
              <CircleHelp size={21} />
            </button>
          </div>
          <Wave />
          <button
            ref={mic}
            className={s.mic}
            disabled={busy || saving || !voiceReady}
            aria-label={
              blocked
                ? "Open microphone help"
                : listening
                  ? "Finish recording"
                  : busy
                    ? "Processing recording"
                    : resume
                      ? "Continue"
                      : "Record set"
            }
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              if (!e.isPrimary || e.button !== 0) return;
              helpClick.current = blocked;
              if (blocked) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              begin(e.pointerId);
            }}
            onPointerUp={(e) => release(e.pointerId)}
            onPointerCancel={(e) => release(e.pointerId, true)}
            onLostPointerCapture={(e) => release(e.pointerId, true)}
            onKeyDown={(e) => {
              if (blocked) return;
              if (e.key !== " " && e.key !== "Enter") return;
              e.preventDefault();
              if (!e.repeat) begin(e.key);
            }}
            onKeyUp={(e) => release(e.key)}
            onBlur={() => {
              if (typeof press.current?.id === "string")
                release(press.current.id, true);
            }}
            onClick={(e) => {
              if (blocked) {
                // A denial can arrive between pointerdown and click.
                if (!e.detail || helpClick.current)
                  openMicHelp(e.currentTarget);
                return;
              }
              // Pointer clicks have a positive click count. Keep assistive activation.
              if (e?.detail || press.current) return;
              if (listening) recording.current?.finish();
              else record(text.trim());
            }}
          >
            {listening ? (
              <Square fill="currentColor" size={36} />
            ) : (
              <Mic size={44} strokeWidth={2.3} />
            )}
          </button>
          <h1>
            {blocked
              ? "Enable your mic"
              : listening || busy
                ? holding
                  ? "Release to finish"
                  : phase + "…"
                : !voiceReady
                  ? "Type your set"
                  : resume
                    ? "Continue"
                    : error
                      ? "Tap to retry"
                      : readyHeading}
          </h1>
          {firstVisit && !blocked && !error && !listening && !busy && (
            <div className={s.example}>{example}</div>
          )}
          {listening || busy ? (
            <>
              <p aria-live="polite">
                {text ||
                  (busy
                    ? used === "Whisper"
                      ? "Transcribing with Cloudflare…"
                      : "Finishing recording…"
                    : phase === "Starting" && used === "Whisper"
                      ? "Wait for Listening before speaking."
                      : holding
                        ? "Speak now · 15 s limit"
                        : "Tap again to finish · 15 s limit")}
              </p>
              {(listening || busy) && (
                <button
                  className={s.secondary}
                  aria-label="Cancel recording"
                  onClick={cancel}
                >
                  Cancel
                </button>
              )}
            </>
          ) : blocked ? (
            <>
              <p role="alert">
                Microphone access denied. Check permissions or type below.
              </p>
              <button
                className={s.secondary}
                onClick={(e) => openMicHelp(e.currentTarget)}
              >
                Microphone help
              </button>
            </>
          ) : checked ? (
            <p aria-live="polite">Microphone ready. Tap or hold to record.</p>
          ) : error ? (
            <>
              <p role="alert">{error}</p>
              {used === "Whisper" && browser && (
                <button
                  className={s.secondary}
                  onClick={() => record(text.trim(), "Browser")}
                >
                  Record again with Browser
                </button>
              )}
              {resume && (
                <button
                  className={s.secondary}
                  onClick={() => {
                    setError("");
                    input.current?.focus();
                  }}
                >
                  Edit transcript
                </button>
              )}
            </>
          ) : (
            <p>
              {starting
                ? "You can type your set now."
                : voiceReady
                  ? "Tap to start and stop, or hold to speak."
                  : "Enter your set below and press the arrow."}
            </p>
          )}
          <form
            hidden={listening || busy}
            onSubmit={(e) => {
              e.preventDefault();
              if (!saving && text.trim()) review(text.trim());
            }}
          >
            <Keyboard size={22} />
            <label className={s.transcript}>
              <input
                ref={input}
                aria-label="Set transcript"
                disabled={listening || busy || saving}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder=" "
              />
              <span aria-hidden>
                {voiceReady ? "Or type your set" : "Type your set"}
              </span>
            </label>
            <button
              type="submit"
              aria-label="Review set"
              disabled={starting || saving || !text.trim() || listening || busy}
            >
              <ArrowUp />
            </button>
          </form>
          <div
            className={s.engines}
            role="group"
            aria-label="Speech recognition"
          >
            {(["Whisper", "Browser"] as const).map((name) => (
              <button
                key={name}
                aria-pressed={
                  voiceReady && (listening || busy ? used : engine) === name
                }
                disabled={
                  busy ||
                  listening ||
                  saving ||
                  (name === "Whisper" ? !!unavailable : !browser)
                }
                onClick={() => {
                  setPreferred(name);
                  try {
                    localStorage.setItem(preferenceKey, name);
                  } catch {
                    // The selection still works for this session.
                  }
                  if (engine !== name) {
                    setError("");
                  }
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <small className={s.disclosure}>
            {starting ? (
              <span className={s.slowStart}>
                Taking longer than usual. Copy your text before reloading.
              </span>
            ) : (
              (!checking || voiceReady) && unavailable
            )}{" "}
            {voiceReady
              ? (listening || busy ? used : engine) === "Whisper"
                ? "Whisper sends completed audio to Cloudflare for transcription."
                : (preferred === "Whisper" && unavailable
                    ? "Using Browser temporarily. "
                    : "") + "Browser may send audio online."
              : !checking && "Voice unavailable. Type your set above."}
          </small>
        </section>
      )}
      {showMicHelp && (
        <MicrophoneHelp
          onDismiss={(action) => {
            setShowMicHelp(false);
            if (action === "ready") {
              setBlocked(false);
              setChecked(true);
              mic.current?.focus();
            } else if (action === "type") input.current?.focus();
          }}
        />
      )}
      <dialog ref={help}>
        <button aria-label="Close" onClick={() => help.current?.close()}>
          <X />
        </button>
        <h2>Logging a set</h2>
        <p>
          Tap the mic and say {example} Tap again to finish within 15 seconds.
          Or type it and press the arrow. Load defaults to kg. Pounds work too.
        </p>
        <p>
          You can add “RPE 9” after the reps. RPE is your perceived effort from
          1 to 10, including half points. You can leave it blank.
        </p>
        <p>
          Review each field before confirming. Confirmed sets stay in this
          browser. Browser speech services may send audio online. This app saves
          no audio.
        </p>
      </dialog>
      {data && sets.length > 0 && <Progress data={data} badge={badge} />}
      <section className={s.log}>
        <h2>
          Session log{" "}
          {data && (
            <span>
              {sets.length} {sets.length === 1 ? "set" : "sets"}
            </span>
          )}
        </h2>
        {!data ? (
          !starting && (
            <p>{warning ? "Log unavailable" : "Restoring workout…"}</p>
          )
        ) : !sets.length ? (
          <div className={s.empty}>
            <Dumbbell size={27} />
            <strong>No sets yet</strong>
            <p>
              Review each set before saving. Compare it with your last workout.
            </p>
          </div>
        ) : (
          <>
            {rows(sets, true)}
            {!draft && !listening && !busy && (
              <button
                className={s.finish}
                disabled={saving || !!text.trim()}
                onClick={() => save({ kind: "finish" })}
              >
                Finish workout
              </button>
            )}
          </>
        )}
      </section>
      {data && !sets.length && history.length > 0 && (
        <PastProgress data={data} />
      )}
      {!!history.length && (
        <section className={s.log}>
          <h2>Workout history</h2>
          {history.map((w) => (
            <details key={w.id}>
              <summary>
                {new Date(w.startedAt).toLocaleString("en-US", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}{" "}
                · {w.sets.length} {w.sets.length === 1 ? "set" : "sets"}
              </summary>
              {rows(w.sets)}
            </details>
          ))}
        </section>
      )}
      <footer>
        Saved on this browser only. Clearing site data deletes workouts.
        <br />
        Voice may use online services. We don’t save audio.
      </footer>
    </>
  );
}
