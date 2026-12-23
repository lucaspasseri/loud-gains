import { it, expect } from "vitest";
import { exerciseKey, interpret, schema } from "./set";
it.each([
  [
    "Lat pulldown, fifty kilos, twelve reps.",
    "Lat pulldown",
    50,
    "kg",
    12,
    undefined,
  ],
  [
    "Bench press, 60 kilograms, 10 repetitions.",
    "Bench press",
    60,
    "kg",
    10,
    undefined,
  ],
  ["Squat, 100 kilos, 8 reps, RPE 9.", "Squat", 100, "kg", 8, 9],
  [
    "Dumbbell curl, 12.5kg, 10 reps.",
    "Dumbbell curl",
    12.5,
    "kg",
    10,
    undefined,
  ],
  [
    "Leg press, two hundred pounds, fifteen reps.",
    "Leg press",
    200,
    "lb",
    15,
    undefined,
  ],
  [
    "Odd lift twenty-one point five lbs 3 reps R.P.E. eight point five",
    "Odd lift",
    21.5,
    "lb",
    3,
    8.5,
  ],
  ["Row 40 10 reps", "Row", 40, "kg", 10, undefined],
] as const)("reads %s", (text, exercise, load, unit, reps, rpe) => {
  expect(schema.parse(interpret(text))).toEqual({
    exercise,
    load,
    unit,
    reps,
    rpe,
  });
});
it.each([
  "",
  "50 kg 10 reps",
  "Curl 12 reps",
  "Curl 50 kg",
  "Curl 50 or 60 kg 10 reps",
  "Curl -10 kg 2 reps",
  "Curl 0 kg 3 reps",
  "Curl 4kg 1.5 reps",
  "Curl 4kg 0 reps",
  "Curl 4kg 3 reps RPE 10.5",
  "Curl 4kg 3 reps RPE 7.2",
  "Curl 4kg 3 reps RPE zero",
  "what!?",
  "Curl 4kg 3 reps twice",
])("requires correction for %s", (text) => {
  expect(schema.safeParse(interpret(text)).success).toBe(false);
});
it("folds case and spacing but preserves variations", () => {
  expect(
    new Set(
      [
        "Bench press",
        "bench press",
        "BENCH PRESS",
        "  Bench   Press",
        "Incline bench press",
        "Dumbbell bench press",
      ].map(exerciseKey),
    ),
  ).toEqual(
    new Set(["bench press", "incline bench press", "dumbbell bench press"]),
  );
});
