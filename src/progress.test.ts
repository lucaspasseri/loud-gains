import { test, expect } from "vitest";
import {
  sessions,
  compare,
  achievement,
  measure,
  records,
  periods,
  monday,
  groupedSets,
} from "./progress";
import type { JournalData, LoggedSet, Workout } from "./workouts";

const time = (day: number) => new Date(2026, 5, day, 10).getTime();
function set(
  reps: number,
  load = 60,
  unit: LoggedSet["unit"] = "kg",
  exerciseId = "bench",
): LoggedSet {
  return {
    reps,
    rpe: undefined,
    load,
    unit,
    exerciseId,
    id: crypto.randomUUID(),
    createdAt: time(5),
  };
}
function workout(day: number, sets: LoggedSet[]): Workout {
  return {
    id: crypto.randomUUID(),
    startedAt: time(day),
    finishedAt: time(day) + 10000,
    sets,
  };
}
const data: JournalData = {
  revision: 1,
  exercises: [],
  workouts: [
    workout(1, [set(10), set(9), set(8)]),
    workout(3, [set(20, 100, "kg", "squat")]),
    workout(5, [set(10), set(10), set(9)]),
  ],
};
const history = sessions(data, "bench");
const [mon, fri] = history;
const ref = fri.sets[2];
test("first N at matching load and separate unequal totals", () => {
  expect(history.map((w) => w.number)).toEqual([1, 3]);
  expect(compare({ ...fri, sets: fri.sets.slice(0, 2) }, mon)).toMatchObject({
    n: 2,
    current: { total: 20 },
    previous: { total: 19 },
    totals: [
      { count: 2, total: 20 },
      { count: 3, total: 27 },
    ],
  });
  expect(compare(fri, mon)).toMatchObject({
    n: 3,
    current: { total: 29, best: 10 },
    previous: { total: 27, best: 10 },
  });
  expect(achievement(data, set(10))).toBeUndefined();
});
test("session and weekly metrics count each set once", () => {
  expect(history.map((w) => measure(w.sets, "volume", ref).value)).toEqual([
    1620, 1740,
  ]);
  const weeks = periods(history, true, time(5));
  expect(weeks).toHaveLength(1);
  expect(weeks[0].partial).toBe(true);
  const sets = weeks[0].sessions.flatMap((w) => w.sets);
  expect(measure(sets, "volume", ref)).toMatchObject({ value: 3360, count: 6 });
  expect(measure(sets, "sets", ref).value).toBe(6);
  expect(measure(sets, "reps", ref).value).toBe(10);
  expect(groupedSets(sets)).toEqual([["60 kg", [10, 9, 8, 10, 10, 9]]]);
});
test("strict records include earlier sets today and are recomputed after undo", () => {
  const heavy = set(8, 62.5),
    more = set(11);
  const today = workout(5, []);
  const log = { ...data, workouts: [...data.workouts, today] };
  expect(achievement(log, heavy)).toBe("New weight record");
  expect(records(fri.sets, heavy).reps).toBeUndefined();
  today.sets.push(heavy);
  expect(achievement(log, more)).toBe("New rep record");
  today.sets.push(more);
  expect(achievement(log, set(11))).toBeUndefined();
  expect(records(today.sets, more, 8)).toEqual({ reps: more, weight: heavy });
  expect(measure(today.sets, "load", ref).best).toBe(heavy);
  expect(compare(workout(5, [heavy]), fri)).toMatchObject({
    target: { load: 60, reps: 10 },
  });
  today.sets.pop();
  expect(achievement(log, more)).toBe("New rep record");
});
test("units, variations, missing observations and empty data", () => {
  const pounds = set(20, 60, "lb");
  const sets = [pounds, set(22, 60, "kg", "incline")];
  expect(records(sets, ref)).toEqual({ reps: undefined, weight: undefined });
  expect(measure([pounds], "volume", ref).value).toBeUndefined();
  expect(measure([set(8, 62.5)], "reps", ref).value).toBeUndefined();
  expect(achievement(data, pounds)).toBeUndefined();
  expect(periods([], true, time(5))).toEqual([]);
  expect(sessions(data, "incline")).toEqual([]);
  expect(compare(mon)).toMatchObject({ kind: "single", other: undefined });
});
test("local Sunday and Monday, same-day sessions and empty weeks", () => {
  const sunday = new Date(2026, 5, 7, 23, 59).getTime();
  expect(monday(sunday)).toBe(new Date(2026, 5, 1, 12).getTime());
  expect(monday(sunday + 60000)).toBe(new Date(2026, 5, 8, 12).getTime());
  const log = sessions(
    { ...data, workouts: [mon, workout(1, [ref]), workout(15, [ref])] },
    "bench",
  );
  expect(periods(log, false, time(15))).toHaveLength(3);
  expect(periods(log, true, time(15)).map((p) => p.sessions.length)).toEqual([
    2, 0, 1,
  ]);
});
