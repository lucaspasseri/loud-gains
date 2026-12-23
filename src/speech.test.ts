import { afterEach, expect, it, vi } from "vitest";
import { createRecording } from "./speech";

afterEach(() => vi.unstubAllGlobals());

class MockRecognition {
  maxAlternatives = 1;
  start() {}
  onresult!: (event: { resultIndex: number; results: unknown[] }) => void;
  onend!: () => void;
  report(parts: string[][], resultIndex = 0, finals = parts.length) {
    this.onresult({
      resultIndex,
      results: parts.map((part, i) =>
        Object.assign(
          part.map((transcript) => ({ transcript })),
          { isFinal: i < finals },
        ),
      ),
    });
  }
}

function record(engine = new MockRecognition()) {
  vi.stubGlobal("window", {
    SpeechRecognition: class {
      constructor() {
        return engine;
      }
    },
    setTimeout,
    clearTimeout,
  });
  const end = vi.fn();
  const update = vi.fn();
  createRecording({
    listening: vi.fn(),
    processing: vi.fn(),
    update,
    end,
  }).start();
  return { engine, update, end };
}

const original = "Bench press 60 kilograms 10 raps";
const valid = "Bench press 60 kilograms 10 reps";

it("requests three choices and returns the engine's valid wording", () => {
  const { engine, end } = record();
  engine.report([
    [original, valid, "Bench press sixty kilograms ten repetitions"],
  ]);
  engine.onend();
  expect(engine.maxAlternatives).toBe(3);
  expect(end).toHaveBeenCalledWith(
    { raw: original, selected: valid },
    false,
    undefined,
  );
});

it.each([
  [original],
  [valid, original],
  [original, valid, "Bench press 65 kilograms 10 reps"],
  [original, "Bench press 60 kilograms 12 reps"],
  [original, "Bench press 60 pounds 10 reps"],
  [original, "Bench press 60 10 reps"],
  [original, valid, "Leg press 60 kilograms 10 reps"],
  [original + " RPE 9", valid + " RPE 8"],
  [original + " RPE 9", valid],
  [original, valid, "Bench press 60 kilograms 11 wraps"],
  ["Row 7.5 kg 0 wraps", "Row 7.5 kg 0 reps"],
])("keeps the first choice for %s / %s / %s", (...choices) => {
  const { engine, end } = record();
  engine.report([choices]);
  engine.onend();
  expect(end).toHaveBeenCalledWith(
    { raw: choices[0], selected: choices[0] },
    false,
    undefined,
  );
});

it("keeps the live first choice and evaluates a final segment in context", () => {
  const { engine, update, end } = record();
  engine.report([["Bench press 60 kilograms"], ["10 raps", "10 reps"]], 0, 1);
  expect(update).toHaveBeenLastCalledWith(original);
  engine.report([["ignored"], ["10 raps", "10 reps"]], 1);
  engine.report([["ignored"], ["ignored"], ["RPE 9"]], 2);
  engine.onend();
  expect(end).toHaveBeenCalledWith(
    { raw: original + " RPE 9", selected: valid + " RPE 9" },
    false,
    undefined,
  );
});

it("never combines two lower-ranked segments", () => {
  const { engine, end } = record();
  engine.report([
    ["Bench press 60 kill", "Bench press 60 kg"],
    ["10 raps", "10 reps"],
  ]);
  engine.onend();
  expect(end).toHaveBeenCalledWith(
    {
      raw: "Bench press 60 kill 10 raps",
      selected: "Bench press 60 kill 10 raps",
    },
    false,
    undefined,
  );
});

it("still starts if optional configuration is rejected and phrases are absent", () => {
  const { engine, end } = record(
    Object.defineProperty(new MockRecognition(), "maxAlternatives", {
      writable: false,
    }),
  );
  engine.report([[valid]]);
  engine.onend();
  expect(end).toHaveBeenCalledWith(
    { raw: valid, selected: valid },
    false,
    undefined,
  );
});

it("leaves an unfinished interim result alone", () => {
  const { engine, end } = record();
  engine.report([[original, valid]], 0, 0);
  engine.onend();
  expect(end).toHaveBeenCalledWith(
    { raw: original, selected: original },
    false,
    undefined,
  );
});

it("preserves decimal load and RPE with a missing repetition label", () => {
  const { engine, end } = record();
  const choice = "Lateral raise 7.5 kg 15 reps RPE 8.5";
  engine.report([
    [
      "Lateral raise seven point five kilograms 15 RPE eight point five",
      choice,
    ],
  ]);
  engine.onend();
  expect(end).toHaveBeenCalledWith(
    {
      raw: "Lateral raise seven point five kilograms 15 RPE eight point five",
      selected: choice,
    },
    false,
    undefined,
  );
});

it.each([
  [
    "Hockey squash 80 kg 10 raps",
    "Hack squat 80 kg 10 wraps",
    "Hack squat 80 kg 10 wraps",
  ],
  [
    "Hot squash 80 kg 10 raps",
    "Back squat 80 kg 10 reps",
    "Hot squash 80 kg 10 raps",
  ],
  [
    "Hot squash 80 kg 10 wraps",
    "Hack squat 85 kg 10 reps",
    "Hot squash 80 kg 10 wraps",
  ],
])("compares speech choices for %s", (raw, alternative, selected) => {
  const { engine, end } = record();
  engine.report([[raw, alternative]]);
  engine.onend();
  expect(end).toHaveBeenCalledWith({ raw, selected }, false, undefined);
});
