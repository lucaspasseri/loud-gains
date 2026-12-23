import dynamic from "next/dynamic";
import { memo, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ChartColumn } from "lucide-react";
import { sessions, compare, records, type Session } from "../progress";
import type { JournalData, LoggedSet } from "../workouts";
import s from "./progress.module.css";
const Trends = dynamic(() => import("./Trends"));
const date = (time: number) =>
  new Date(time).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const performanceOf = (set: LoggedSet) =>
  set.load + " " + set.unit + " × " + set.reps;
const delta = (n: number) =>
  n > 0 ? "+" + n : n === 0 ? "unchanged" : String(n);
function Headline({
  current,
  previous,
}: {
  current: Session;
  previous?: Session;
}) {
  const result = compare(current, previous);
  const { last } = result;
  if (result.kind === "single") {
    return (
      <div className={s.headline}>
        <strong>
          {performanceOf(last)}
          {result.other && " vs " + performanceOf(result.other)}
        </strong>
        <small>
          {result.target
            ? "Weight for " + last.reps + "+ reps"
            : result.other
              ? "Latest sets at different loads"
              : previous
                ? "No previous sets in " + last.unit
                : "First session for this exercise"}
        </small>
      </div>
    );
  }
  const { current: a, previous: b, n, totals } = result;
  return (
    <div className={s.headline}>
      <strong>
        {a.total} vs {b.total} reps
      </strong>{" "}
      · {delta(a.total - b.total)}
      <small>
        First {n} matching {n === 1 ? "set" : "sets"} at {last.load} {last.unit}{" "}
        <br />
        Best set · {a.best} vs {b.best} reps ({delta(a.best - b.best)})
      </small>
      {totals && (
        <small>
          All at this load ·{" "}
          {totals
            .map(
              (t) =>
                t.total +
                " reps / " +
                t.count +
                (t.count === 1 ? " set" : " sets"),
            )
            .join(" vs ")}
        </small>
      )}
    </div>
  );
}
function cell(set?: LoggedSet) {
  return set ? (
    <>
      {performanceOf(set)}
      <small>RPE {set.rpe ?? "—"}</small>
    </>
  ) : (
    "—"
  );
}
function Best({ set }: { set?: LoggedSet }) {
  return set ? (
    <>
      <b>{performanceOf(set)}</b>
      <small>{date(set.createdAt)}</small>
    </>
  ) : (
    <>—</>
  );
}
export default memo(function Progress({
  data,
  badge,
}: {
  data: JournalData;
  badge?: string;
}) {
  const latest = data.workouts.at(-1)!.sets.at(-1)!;
  const [choice, choose] = useState<string>();
  const [revision, setRevision] = useState(data.revision);
  const [dismissed, dismiss] = useState(false);
  const id =
    revision === data.revision
      ? (choice ?? latest.exerciseId)
      : latest.exerciseId;
  const history = useMemo(() => sessions(data, id), [data, id]);
  const current = history.at(-1)!;
  const last = current.sets.at(-1)!;
  const [selected, select] = useState<string>();
  const index = selected
    ? history.findIndex((w) => w.id === selected)
    : history.length - 2;
  const previous = history[index];
  const [expanded, expand] = useState(false);
  const [target, setTarget] = useState("");
  if (revision !== data.revision) {
    setRevision(data.revision);
    choose(undefined);
    select(undefined);
    setTarget("");
    dismiss(false);
  }
  const all = useMemo(() => history.flatMap((w) => w.sets), [history]);
  const best = records(all, last, Number(target) || last.reps);
  const [showLast, toggleLast] = useState(false);
  const prior = data.workouts.findLast((w) => w.finishedAt !== undefined);
  const names = new Map(data.exercises.map((e) => [e.id, e.name]));
  const logged = new Set(
    data.workouts.flatMap((w) => w.sets.map((set) => set.exerciseId)),
  );
  return (
    <section aria-label="Exercise progress" className={s.panel}>
      <div className={s.line}>
        <span>Exercise progress</span>
        {prior && (
          <button
            aria-expanded={showLast}
            onClick={() => toggleLast(!showLast)}
          >
            Last workout
          </button>
        )}
      </div>
      {showLast && prior && (
        <div className={s.inset}>
          <b>
            {date(prior.startedAt)} · #{data.workouts.indexOf(prior) + 1}
          </b>
          {[...new Set(prior.sets.map((set) => set.exerciseId))].map((key) => (
            <div key={key}>
              {names.get(key)} ·{" "}
              {prior.sets
                .filter((set) => set.exerciseId === key)
                .map(performanceOf)
                .join(", ")}
            </div>
          ))}
        </div>
      )}
      <select
        className={s.title}
        aria-label="Choose movement"
        value={id}
        onChange={(e) => {
          dismiss(true);
          choose(e.target.value);
          select(undefined);
          setTarget("");
        }}
      >
        {[...logged].map((key) => (
          <option key={key} value={key}>
            {names.get(key)}
          </option>
        ))}
      </select>
      {badge && !dismissed && id === latest.exerciseId && (
        <span key={latest.id} className={s.badge} role="note">
          {badge}
        </span>
      )}
      <Headline current={current} previous={previous} />
      {history.length > 2 && (
        <div className={s.line}>
          <button
            disabled={index <= 0}
            onClick={() => select(history[index - 1].id)}
          >
            <ChevronLeft size={16} /> Earlier
          </button>
          <button disabled={!selected} onClick={() => select(undefined)}>
            Most recent
          </button>
          <button
            disabled={index >= history.length - 2}
            onClick={() => select(history[index + 1].id)}
          >
            Later <ChevronRight size={16} />
          </button>
        </div>
      )}
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>
              {current.finishedAt === undefined ? "In progress" : "Latest"}
              <small>
                {date(current.startedAt)} · #{current.number}
              </small>
            </th>
            <th>
              {selected ? "Selected" : "Previous"}
              <small>
                {previous
                  ? date(previous.startedAt) + " · #" + previous.number
                  : "—"}
              </small>
            </th>
          </tr>
        </thead>
        <tbody>
          {Array.from(
            {
              length: Math.max(current.sets.length, previous?.sets.length ?? 0),
            },
            (_, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{cell(current.sets[i])}</td>
                <td>{cell(previous?.sets[i])}</td>
              </tr>
            ),
          )}
        </tbody>
      </table>
      <div className={s.bests}>
        <div>
          All-time best at {last.load} {last.unit}
          <Best set={best.reps} />
        </div>
        <div>
          Best weight for {target || last.reps}+ reps
          <Best set={best.weight} />
        </div>
      </div>
      <button
        className={s.expand}
        aria-expanded={expanded}
        onClick={() => expand(!expanded)}
      >
        <ChartColumn size={18} />
        {expanded ? "Hide trends" : "Explore trends"}
      </button>
      {expanded && (
        <>
          <label className={s.line}>
            Rep target ({last.unit})
            <input
              type="number"
              min="1"
              step="1"
              placeholder={String(last.reps)}
              value={target}
              onChange={(e) => {
                const v = e.target.valueAsNumber;
                if (!e.target.value || (Number.isSafeInteger(v) && v > 0))
                  setTarget(e.target.value);
              }}
            />
          </label>
          <Trends
            key={id}
            history={history}
            selected={selected}
            select={select}
          />
        </>
      )}
    </section>
  );
});
