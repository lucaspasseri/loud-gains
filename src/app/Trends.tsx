import { useState } from "react";
import {
  daysAfter,
  groupedSets,
  measure,
  periods,
  type Metric,
  type Session,
} from "../progress";
import s from "./progress.module.css";

const labels = {
  reps: "Best reps",
  load: "Heaviest weight",
  volume: "Volume load",
  sets: "Logged sets",
};
const short = (time: number) =>
  new Date(time).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
const format = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 10 });
const size = 4;
export default function Trends({
  history,
  selected,
  select,
}: {
  history: Session[];
  selected?: string;
  select: (id?: string) => void;
}) {
  const current = history.at(-1)!;
  const latest = current.sets.at(-1)!;
  const sets = history.flatMap((w) => w.sets);
  const weights = Array.from(
    new Map(sets.map((set) => [set.load + " " + set.unit, set])),
  );
  const [weight, setWeight] = useState("");
  const reference = weights.find(([key]) => key === weight)?.[1] ?? latest;
  const [metric, setMetric] = useState<Metric>("reps");
  const [weekly, setWeekly] = useState(false);
  const [now] = useState(() => Date.now());
  const [lastId, setLastId] = useState(latest.id);
  const [offset, page] = useState(0);
  const [week, setWeek] = useState<number>();
  if (lastId !== latest.id) {
    setLastId(latest.id);
    page(0);
    setWeek(undefined);
    setWeight("");
  }
  const points = periods(history, weekly, now);
  const end = Math.max(1, points.length - offset);
  const visible = points.slice(Math.max(0, end - size), end).map((point) => ({
    ...point,
    ...measure(
      point.sessions.flatMap((w) => w.sets),
      metric,
      reference,
    ),
  }));
  const max = Math.max(...visible.map((p) => p.value ?? 0));
  const unit =
    metric === "volume"
      ? reference.unit + "·reps"
      : metric === "load"
        ? reference.unit
        : metric;
  const focus = history.find((w) => w.id === selected) ?? current;
  const detail =
    weekly && week !== undefined
      ? points.find((p) => p.start === week)
      : points.find((p) => p.sessions.includes(focus));
  function reset() {
    select(undefined);
    page(0);
    setWeek(undefined);
  }
  return (
    <div className={s.trends}>
      <div className={s.controls}>
        <select
          aria-label="Metric"
          value={metric}
          onChange={(e) => setMetric(e.target.value as Metric)}
        >
          {Object.entries(labels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Grouping"
          value={weekly ? "week" : "session"}
          onChange={(e) => {
            setWeekly(e.target.value === "week");
            reset();
          }}
        >
          <option value="session">Session</option>
          <option value="week">Week</option>
        </select>
      </div>
      <div className={s.line}>
        <select
          aria-label="Chart weight"
          value={reference.load + " " + reference.unit}
          onChange={(e) => setWeight(e.target.value)}
        >
          {weights
            .filter(
              ([, set], i) =>
                metric === "reps" ||
                (set.unit === reference.unit
                  ? set.load === reference.load
                  : weights.findIndex(
                      ([, other]) => other.unit === set.unit,
                    ) === i),
            )
            .map(([key, set]) => (
              <option value={key} key={key}>
                {metric === "reps" ? key : set.unit}
              </option>
            ))}
        </select>
        <span>
          {max ? "0–" + format(max) : "No matches"} {unit}
        </span>
      </div>
      <div className={s.plot}>
        {visible.map((p) => {
          const chosen =
            p.start === detail?.start && p.sessions[0] === detail.sessions[0];
          const isLatest = p.sessions.includes(current);
          return (
            <button
              key={p.sessions[0]?.id ?? p.start}
              aria-pressed={chosen}
              data-current={isLatest}
              onClick={() => {
                if (weekly) setWeek(p.start);
                else select(isLatest ? undefined : p.sessions[0].id);
              }}
            >
              <b>{p.value === undefined ? "—" : format(p.value)}</b>
              <small>
                {p.best && metric === "load"
                  ? "× " + p.best.reps
                  : p.count
                    ? p.count + (p.count === 1 ? " set" : " sets")
                    : "—"}
              </small>
              <svg width="32" height="82" aria-hidden>
                {p.value !== undefined && (
                  <rect
                    x="2"
                    width="28"
                    rx="4"
                    y={80 - (80 * p.value) / max}
                    height={(80 * p.value) / max}
                    fill="currentColor"
                  />
                )}
              </svg>
              <span>
                {short(p.start)}
                <br />
                {weekly
                  ? "– " + short(daysAfter(p.start, 6))
                  : "#" + p.sessions[0].number}
              </span>
              <small>
                {p.partial
                  ? weekly
                    ? "Week so far"
                    : "In progress"
                  : isLatest
                    ? "Latest"
                    : ""}
              </small>
            </button>
          );
        })}
      </div>
      <div className={s.line}>
        <button disabled={end <= size} onClick={() => page(offset + size)}>
          Older
        </button>
        <button onClick={reset}>Latest trends</button>
        <button
          disabled={!offset}
          onClick={() => page(Math.max(0, offset - size))}
        >
          Newer
        </button>
      </div>
      {detail && (
        <div className={s.inset}>
          <b>
            {weekly
              ? short(detail.start) +
                " – " +
                short(daysAfter(detail.start, 6)) +
                ", " +
                new Date(detail.start).getFullYear()
              : labels[metric]}{" "}
            · {unit}
          </b>
          {!detail.sessions.length && <p>No sessions logged</p>}
          {detail.sessions.map((w) => {
            const point = measure(w.sets, metric, reference);
            return (
              <div key={w.id}>
                <button
                  onClick={() => select(w === current ? undefined : w.id)}
                >
                  #{w.number} · {short(w.startedAt)},{" "}
                  {new Date(w.startedAt).getFullYear()} ·{" "}
                  {w === current ? "Latest" : "Compare"}
                </button>
                {point.value === undefined
                  ? "No matching sets"
                  : format(point.value) +
                    " " +
                    unit +
                    " · " +
                    point.count +
                    (point.count === 1 ? " set" : " sets")}
                {groupedSets(w.sets).map(([weight, reps]) => (
                  <div key={weight}>
                    {weight} · {reps.length}{" "}
                    {reps.length === 1 ? "set" : "sets"} · {reps.join(", ")}{" "}
                    reps
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
