"use client";
import { useEffect, useRef, useState } from "react";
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
import { interpret, schema, type Entry, type Draft } from "../set";
import { createRecording } from "../speech";
import s from "./journal.module.css";

const HOLD_MS = 300;
const pressTime = () => performance.now();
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

type RecordSet = Entry & { number: number; id: number };
export default function Journal() {
  const [sets, setSets] = useState<RecordSet[]>([]);
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [phase, setPhase] = useState<
    "Ready" | "Starting" | "Listening" | "Processing" | "Recorded"
  >("Ready");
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
    record(resume ? text.trim() : "");
  }
  function release(id: number | string, cancelled = false) {
    if (press.current?.id !== id) return;
    const held = pressTime() - press.current.started >= HOLD_MS;
    resetPress();
    if (cancelled) cancel();
    else if (held) recording.current?.finish();
  }
  const input = useRef<HTMLInputElement>(null);
  const reviewTimer = useRef<number | undefined>(undefined);
  const locked = useRef(false);
  const serial = useRef(0);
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
  function review(value: string) {
    setError("");
    setPhase("Ready");
    setText(value);
    setDraft(interpret(value));
    locked.current = false;
  }
  function record(prefix = "") {
    if (recording.current || reviewTimer.current !== undefined) return;
    setError("");
    setText(prefix);
    setPhase("Starting");
    const combine = (value: string) =>
      [prefix, value].filter(Boolean).join(" ");
    const session = createRecording({
      listening: () => setPhase("Listening"),
      update: (value) => setText(combine(value)),
      processing: () => {
        resetPress();
        setPhase("Processing");
      },
      end(value, requested, reason) {
        resetPress();
        recording.current = undefined;
        const full = combine(value);
        setText(full);
        if (
          reason ||
          !value ||
          (!requested && !schema.safeParse(interpret(full)).success)
        ) {
          setPhase("Ready");
          setError(
            reason === "unavailable"
              ? "Speech recognition is unavailable in this browser. Type your set below."
              : reason === "not-allowed" || reason === "service-not-allowed"
                ? "Microphone or speech access denied. Check permissions or type below."
                : reason && reason !== "no-speech"
                  ? "Speech recognition failed. Check your microphone and connection or type below."
                  : !value
                    ? "No speech detected. Try again or type your set."
                    : "Recording interrupted. Continue speaking or edit your transcript.",
          );
          return;
        }
        setPhase("Processing");
        reviewTimer.current = window.setTimeout(() => {
          reviewTimer.current = undefined;
          review(full);
        }, 150);
      },
    });
    recording.current = session;
    session.start();
  }
  function cancel() {
    if (!recording.current) return;
    resetPress();
    recording.current.cancel();
    recording.current = undefined;
    setText("");
    setPhase("Ready");
  }
  const resume = Boolean(error && text.trim());
  const result = draft && schema.safeParse(draft);
  const key = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");
  const number =
    1 +
    sets.filter((set) => key(set.exercise) === key(draft?.exercise ?? ""))
      .length;
  function confirm() {
    if (locked.current || !result?.success) return;
    locked.current = true;
    setSets([{ ...result.data, number, id: ++serial.current }, ...sets]);
    setText("");
    setDraft(undefined);
    setPhase("Recorded");
  }
  function field(name: keyof Draft) {
    return {
      value: draft?.[name] ?? "",
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
      ) => {
        if (draft) setDraft({ ...draft, [name]: e.target.value });
      },
    };
  }
  return (
    <>
      {draft ? (
        <form
          className={s.review}
          onSubmit={(e) => {
            e.preventDefault();
            confirm();
          }}
        >
          <h2>
            Review set <span>Set {number}</span>
          </h2>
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
            <button disabled={!result?.success}>
              <Check size={19} />
              Confirm set
            </button>
          </div>
        </form>
      ) : (
        <section className={s.recorder} data-active={listening}>
          <div className={s.top}>
            <span role="status">
              <i />
              {error ? (resume ? "Interrupted" : "Error") : phase}
            </span>
            <button
              aria-label="How to log a set"
              onClick={() => help.current?.showModal()}
            >
              <CircleHelp size={21} />
            </button>
          </div>
          <Wave />
          <button
            className={s.mic}
            disabled={busy}
            aria-label={
              listening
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
              e.currentTarget.setPointerCapture(e.pointerId);
              begin(e.pointerId);
            }}
            onPointerUp={(e) => release(e.pointerId)}
            onPointerCancel={(e) => release(e.pointerId, true)}
            onLostPointerCapture={(e) => release(e.pointerId, true)}
            onKeyDown={(e) => {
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
              // Pointer clicks have a positive click count. Keep assistive activation.
              if (e?.detail || press.current) return;
              if (listening) recording.current?.finish();
              else record(resume ? text.trim() : "");
            }}
          >
            {listening ? (
              <Square fill="currentColor" size={36} />
            ) : (
              <Mic size={44} strokeWidth={2.3} />
            )}
          </button>
          <h1>
            {listening || busy
              ? holding
                ? "Release to finish"
                : phase + "…"
              : resume
                ? "Continue"
                : error
                  ? "Tap to retry"
                  : "Tap or hold"}
          </h1>
          {listening || busy ? (
            <>
              <p aria-live="polite">
                {text ||
                  (busy
                    ? "Finishing recording…"
                    : holding
                      ? "Speak now · 15 s limit"
                      : "Tap again to finish · 15 s limit")}
              </p>
              {listening && (
                <button
                  className={s.secondary}
                  aria-label="Cancel recording"
                  onClick={cancel}
                >
                  Cancel
                </button>
              )}
            </>
          ) : error ? (
            <>
              <p role="alert">{error}</p>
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
            <p>Tap to record or hold to speak.</p>
          )}
          <form
            hidden={listening || busy}
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) review(text.trim());
            }}
          >
            <Keyboard size={22} />
            <input
              ref={input}
              aria-label="Set transcript"
              disabled={listening || busy}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Or type your set here…"
            />
            <button
              aria-label="Review set"
              disabled={!text.trim() || listening || busy}
            >
              <ArrowUp />
            </button>
          </form>
        </section>
      )}
      <dialog ref={help}>
        <button aria-label="Close" onClick={() => help.current?.close()}>
          <X />
        </button>
        <h2>Logging a set</h2>
        <p>
          Tap the mic and say “Squat, 100 kilos, 8 reps, RPE 9” and tap again to
          finish within 15 seconds. Or type it and press the arrow. Load
          defaults to kg. Pounds work too.
        </p>
        <p>
          RPE is your perceived effort from 1 to 10, including half points. You
          can leave it blank.
        </p>
        <p>
          Review each field before confirming. Sets disappear on reload. Browser
          speech services may send audio online. This app saves no audio.
        </p>
      </dialog>
      <section className={s.log}>
        <h2>
          Session log{" "}
          <span>
            {sets.length} {sets.length === 1 ? "set" : "sets"}
          </span>
        </h2>
        {!sets.length ? (
          <div className={s.empty}>
            <Dumbbell size={27} />
            <strong>No sets yet</strong>
            <p>Speak or type to log your first set.</p>
          </div>
        ) : (
          sets.map(({ exercise, id, number, load, unit, reps, rpe }, index) => (
            <div key={id} className={s.row}>
              <div>
                <strong>{exercise}</strong>
                <p>
                  Set {number} · {load} {unit} × {reps} reps{" "}
                  {rpe && `· RPE ${rpe}`}
                </p>
              </div>
              {!index && !draft && !listening && !busy && (
                <button
                  className={s.link}
                  onClick={() => {
                    setSets(sets.slice(1));
                    setPhase("Ready");
                  }}
                >
                  <Undo2 size={16} /> Undo
                </button>
              )}
            </div>
          ))
        )}
      </section>
      <footer>
        Temporary session · Refreshing clears sets.
        <br />
        Voice may use online services. We don’t save audio.
      </footer>
    </>
  );
}
