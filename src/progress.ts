import type { JournalData, LoggedSet, Workout } from "./workouts";

export function sessions(data: JournalData, exerciseId: string) {
  return data.workouts
    .map((w, index) => ({
      ...w,
      number: index + 1,
      sets: w.sets.filter((s) => s.exerciseId === exerciseId),
    }))
    .filter((w) => w.sets.length);
}
export type Session = ReturnType<typeof sessions>[number];
export function highest(sets: LoggedSet[], key: "reps" | "load") {
  return sets.reduce<LoggedSet | undefined>(
    (best, s) => (!best || s[key] > best[key] ? s : best),
    undefined,
  );
}
export function records(
  sets: LoggedSet[],
  reference: LoggedSet,
  target = reference.reps,
) {
  const matching = sets.filter(
    (s) => s.exerciseId === reference.exerciseId && s.unit === reference.unit,
  );
  return {
    reps: highest(
      matching.filter((s) => s.load === reference.load),
      "reps",
    ),
    weight: highest(
      matching.filter((s) => s.reps >= target),
      "load",
    ),
  };
}
// Called only for a committed append, against the pre-transaction snapshot.
export function achievement(before: JournalData, set: LoggedSet) {
  const prior = records(
    before.workouts.flatMap((w) => w.sets),
    set,
  );
  if (prior.reps && set.reps > prior.reps.reps) return "New rep record";
  if (prior.weight && set.load > prior.weight.load) return "New weight record";
}
function summary(sets: LoggedSet[]) {
  return {
    best: highest(sets, "reps")!.reps,
    total: sets.reduce((sum, s) => sum + s.reps, 0),
    count: sets.length,
  };
}
export function compare(current: Workout, previous?: Workout) {
  const last = current.sets.at(-1)!;
  const sameUnit = (w: Workout) => w.sets.filter((s) => s.unit === last.unit);
  const atLoad = (w: Workout) =>
    sameUnit(w).filter((s) => s.load === last.load);
  const today = atLoad(current);
  const then = previous ? atLoad(previous) : [];
  if (!then.length) {
    const other = previous ? sameUnit(previous) : [];
    const target = highest(
      other.filter((s) => s.reps >= last.reps),
      "load",
    );
    return {
      kind: "single" as const,
      last,
      other: target ?? other.at(-1),
      target,
    };
  }
  const n = Math.min(today.length, then.length);
  return {
    kind: "matched" as const,
    last,
    n,
    current: summary(today.slice(0, n)),
    previous: summary(then.slice(0, n)),
    totals:
      today.length === then.length
        ? undefined
        : [summary(today), summary(then)],
  };
}

export type Metric = "reps" | "load" | "volume" | "sets";
export function measure(
  sets: LoggedSet[],
  metric: Metric,
  reference: LoggedSet,
) {
  const matches = sets.filter(
    (s) =>
      s.unit === reference.unit &&
      (metric !== "reps" || s.load === reference.load),
  );
  const best =
    metric === "load" || metric === "reps"
      ? highest(matches, metric)
      : undefined;
  const value = !matches.length
    ? undefined
    : metric === "sets"
      ? matches.length
      : metric === "volume"
        ? matches.reduce((sum, s) => sum + s.load * s.reps, 0)
        : best?.[metric];
  return { value, count: matches.length, best };
}

export function monday(time: number) {
  const date = new Date(time);
  date.setHours(12, 0, 0, 0);
  return date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
}
export function daysAfter(time: number, days: number) {
  const date = new Date(time);
  return date.setDate(date.getDate() + days);
}
export function periods(history: Session[], weekly: boolean, now: number) {
  if (!weekly)
    return history.map((session) => ({
      start: session.startedAt,
      sessions: [session],
      partial: session.finishedAt === undefined,
    }));
  const weeks = new Map<number, Session[]>();
  for (const session of history) {
    const start = monday(session.startedAt);
    const group = weeks.get(start) ?? [];
    group.push(session);
    weeks.set(start, group);
  }
  const result = [];
  const starts = [...weeks.keys()].sort((a, b) => a - b);
  for (
    let start = starts[0];
    start <= starts[starts.length - 1];
    start = daysAfter(start, 7)
  ) {
    const sessions = weeks.get(start) ?? [];
    result.push({
      start,
      sessions,
      partial:
        start === monday(now) ||
        sessions.some((s) => s.finishedAt === undefined),
    });
  }
  return result;
}
export function groupedSets(sets: LoggedSet[]) {
  const groups = new Map<string, number[]>();
  for (const set of sets) {
    const key = set.load + " " + set.unit;
    const reps = groups.get(key) ?? [];
    reps.push(set.reps);
    groups.set(key, reps);
  }
  return [...groups];
}
