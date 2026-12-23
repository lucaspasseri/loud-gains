import { exerciseKey, type Entry } from "./set";

export type LoggedSet = Omit<Entry, "exercise"> & {
  id: string;
  exerciseId: string;
  createdAt: number;
};
export type Workout = {
  id: string;
  startedAt: number;
  finishedAt?: number;
  sets: LoggedSet[];
};
export type JournalData = {
  revision: number;
  workouts: Workout[];
  exercises: { id: string; name: string }[];
};
export type Change =
  { kind: "confirm"; entry: Entry } | { kind: "undo" | "finish" };
export interface WorkoutStore {
  load(): Promise<JournalData>;
  save(revision: number, change: Change): Promise<JournalData>;
}

export function active(data: JournalData) {
  const last = data.workouts.at(-1);
  return last?.finishedAt === undefined ? last : undefined;
}

// Mutate only the transaction's private copy. Array positions encode recording order.
function apply(data: JournalData, change: Change) {
  let workout = active(data);
  const now = Date.now();
  const id = () => crypto.getRandomValues(new Uint32Array(4)).join("-");
  if (change.kind === "confirm") {
    if (!workout) {
      workout = { id: id(), startedAt: now, sets: [] };
      data.workouts.push(workout);
    }
    const { exercise, ...values } = change.entry;
    const exerciseId = exerciseKey(exercise);
    if (!data.exercises.some((e) => e.id === exerciseId)) {
      data.exercises.push({
        id: exerciseId,
        name: exercise.replace(/\s+/g, " "),
      });
    }
    workout.sets.push({ ...values, id: id(), exerciseId, createdAt: now });
  } else if (workout) {
    if (change.kind === "finish") workout.finishedAt = now;
    else {
      workout.sets.pop();
      if (!workout.sets.length) data.workouts.pop();
    }
  }
  data.revision++;
}

export class Conflict extends Error {}

// A single versioned snapshot keeps the first set, exercise and workout atomic.
function transact(edit?: {
  revision: number;
  change: Change;
}): Promise<JournalData> {
  let timer: number | undefined;
  return new Promise<JournalData>((resolve, reject) => {
    const open = indexedDB.open("loud-gains", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("journal");
    open.onerror = () => reject(open.error);
    let blocked = false;
    // Never time out a write that could still commit after reporting failure.
    if (!edit)
      timer = window.setTimeout(() => {
        blocked = true;
        reject(new Error("Workout restoration timed out"));
      }, 8000);
    open.onblocked = () => {
      blocked = true;
      reject(new Error("Database blocked"));
    };
    open.onsuccess = () => {
      const db = open.result;
      try {
        if (blocked) return;
        const tx = db.transaction("journal", edit ? "readwrite" : "readonly");
        const store = tx.objectStore("journal");
        const read = store.get("log");
        let data: JournalData;
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => resolve(data);
        read.onsuccess = () => {
          try {
            data = read.result ?? { revision: 0, workouts: [], exercises: [] };
            if (!edit) return;
            if (data.revision !== edit.revision) throw new Conflict();
            apply(data, edit.change);
            store.put(data, "log");
          } catch (error) {
            reject(error);
            tx.abort();
          }
        };
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  }).finally(() => window.clearTimeout(timer));
}
export const localWorkouts: WorkoutStore = {
  load: () => transact(),
  save: (revision, change) => transact({ revision, change }),
};
