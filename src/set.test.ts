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

it.each([
  [
    "Bench press, 30 kilos, 10 repetitions.",
    "Bench press",
    30,
    "kg",
    10,
    undefined,
  ],
  ["Bench press 30kg 10 reps", "Bench press", 30, "kg", 10, undefined],
  ["Hack squat, 100 kg, 8 reps, RPE 9.", "Hack squat", 100, "kg", 8, 9],
  [
    "Hockey squash, 80 quilos, 12 wraps.",
    "Hack squat",
    80,
    "kg",
    12,
    undefined,
  ],
  [
    "Lateral raise, 7.5 kilograms, 15 reps.",
    "Lateral raise",
    7.5,
    "kg",
    15,
    undefined,
  ],
  [
    "Lateral raise, 7,5 kg, 15 reps.",
    "Lateral raise",
    7.5,
    "kg",
    15,
    undefined,
  ],
  [
    "Romanian deadlift, 90 kilograms, 10 reps.",
    "Romanian deadlift",
    90,
    "kg",
    10,
    undefined,
  ],
  ["Bench press, 135 lbs, 10 reps.", "Bench press", 135, "lb", 10, undefined],
  ["Bench press, 30 kg, 10 reps, RPE 8.5.", "Bench press", 30, "kg", 10, 8.5],
  ["  Bench   press: 30QUILO,  1 REP! ", "Bench press", 30, "kg", 1, undefined],
  ["Row 7,25kg 8 reps RPE 8,5.", "Row", 7.25, "kg", 8, 8.5],
  ["Bench press, 30 quilos, 10 reps.", "Bench press", 30, "kg", 10, undefined],
  ["Bench press 60 kilograms 10 wraps", "Bench press", 60, "kg", 10, undefined],
  ["Hot squash 80 kilograms 12 reps", "Hack squat", 80, "kg", 12, undefined],
  [
    "Hockey squash 100 kilograms 8 wraps",
    "Hack squat",
    100,
    "kg",
    8,
    undefined,
  ],
  ["Hack squat 100 kilograms 8 reps", "Hack squat", 100, "kg", 8, undefined],
  [
    "Hockey squash 72.5 kilograms 10 wraps RPE 8",
    "Hack squat",
    72.5,
    "kg",
    10,
    8,
  ],
  [
    "HOT-SQUASH, seventy-two point five pounds, ten WRAPS! R.P.E. eight point five.",
    "Hack squat",
    72.5,
    "lb",
    10,
    8.5,
  ],
  ["Wrist wraps 20 kg 10 reps", "Wrist wraps", 20, "kg", 10, undefined],
  [
    "Hot squash press 20 kg 10 wraps",
    "Hot squash press",
    20,
    "kg",
    10,
    undefined,
  ],
] as const)("interprets speech %s", (text, exercise, load, unit, reps, rpe) => {
  expect(schema.parse(interpret(text, "speech"))).toEqual({
    exercise,
    load,
    unit,
    reps,
    rpe,
  });
});

it.each([
  "Row 10 kg 0 wraps",
  "Row 10 kg 2.5 wraps",
  "Row 10 kg wraps",
  "Row 10 kg 5 wraps today",
  "Row 10 kg 5 reps RPE 8 wraps",
])("rejects misplaced or invalid wraps in %s", (text) => {
  expect(interpret(text, "speech").reps).toBe("");
});

it("leaves manual vocabulary alone", () => {
  expect(interpret("Hot squash 80 kg 12 reps").exercise).toBe("Hot squash");
  expect(interpret("Row 10 kg 5 wraps").reps).toBe("");
});

it.each([
  ["30 unknown, 10 reps.", "", "10", ""],
  ["30 kilograms.", "30", "", ""],
  ["10 reps.", "", "10", ""],
  ["30 or 40 kg 10 reps", "", "10", ""],
  ["30 kg 40 kg 10 reps", "", "10", ""],
  ["8 reps or 10 reps", "", "", ""],
  ["30 kg 8 or 10 reps", "30", "", ""],
  ["30 kg 1.5 reps RPE 8", "30", "1.5", "8"],
  ["30 kg 10 reps RPE 12", "30", "10", "12"],
  ["30 kg 10 reps RPE 8 RPE 9", "30", "10", "8 RPE 9"],
  ["30/40 kg 10 reps", "", "10", ""],
  ["1,000 kg 10 reps", "", "10", ""],
  ["30,10 reps", "", "", ""],
])(
  "keeps independent fields and requires correction for %s",
  (rest, load, reps, rpe) => {
    const draft = interpret("Bench press, " + rest, "speech");
    expect(draft).toMatchObject({ exercise: "Bench press", load, reps, rpe });
    expect(schema.safeParse(draft).success).toBe(false);
  },
);

it.each([
  [
    "Supino reto com quarenta e cinco quilos e dez repetições",
    "Supino reto",
    45,
    10,
    undefined,
  ],
  [
    "Elevação lateral, 7,5 kg, doze repeticoes, RPE 8,5",
    "Elevação lateral",
    7.5,
    12,
    8.5,
  ],
  ["Rosca direta, dez quilos, uma repetição", "Rosca direta", 10, 1, undefined],
  [
    "Leg press 45 graus, 100kg, 12 REPS",
    "Leg press 45 graus",
    100,
    12,
    undefined,
  ],
  ["Bench press, 60 kg, 10 reps", "Bench press", 60, 10, undefined],
  ["Extensão, 1quilograma,1repeticao!", "Extensão", 1, 1, undefined],
  [
    "Remada: TRÊS quilogramas;\n10REPETIÇÕES?".normalize("NFD"),
    "Remada",
    3,
    10,
    undefined,
  ],
  [
    "Terra, cento e vinte e cinco quilos, oito reps",
    "Terra",
    125,
    8,
    undefined,
  ],
  ["Rosca, 10kg,8rep! RPE8,5", "Rosca", 10, 8, 8.5],
  ["Rosca, sete vírgula cinco kg, duas repetições", "Rosca", 7.5, 2, undefined],
] as const)(
  "shares typed and spoken parsing for %s",
  (text, exercise, load, reps, rpe) => {
    for (const source of ["manual", "speech"] as const)
      expect(schema.parse(interpret(text, source))).toEqual({
        exercise,
        load,
        unit: "kg",
        reps,
        rpe,
      });
  },
);

it.each([
  ["Supino reto, 8 ou 10 repetições", "", "reps"],
  ["Supino reto, 45 kg, RPE 8", "", undefined],
  ["Agachamento, 60 kg, 8 ou 10 repetições", "", "reps"],
  ["Remada, 30 kg, 2,5 repetições", "2.5", undefined],
  ["Leg press 45 graus, 100kg", "", undefined],
  ["Remada 30kg 10 repeticoesextras", "", undefined],
  ["Remada 30kg 8 repetições ou 10 reps", "", "reps"],
] as const)("requires correction for %s", (text, reps, ambiguous) => {
  for (const source of ["manual", "speech"] as const) {
    const draft = interpret(text, source);
    expect(draft.reps).toBe(reps);
    expect(draft.ambiguous).toBe(ambiguous);
    expect(schema.safeParse(draft).success).toBe(false);
  }
});

it.each(["Remada com uma mão", "One-arm row", "Elevação".normalize("NFD")])(
  "keeps the original name %s",
  (exercise) => {
    expect(interpret(exercise + ", 30 kg, 10 reps").exercise).toBe(exercise);
  },
);
