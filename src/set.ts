import { z } from "zod";
import { spokenExercise, spokenRepLabels } from "./speechVocabulary";

const positive = z
  .string()
  .regex(/^\d+(?:\.\d+)?$/)
  .transform(Number)
  .pipe(z.number().positive().max(Number.MAX_SAFE_INTEGER));
export const schema = z.object({
  exercise: z.string().trim().regex(/[a-z]/i),
  load: positive,
  unit: z.enum(["kg", "lb"]),
  reps: positive.pipe(z.int()),
  rpe: z.union([
    z.literal("").transform(() => undefined),
    positive.pipe(z.number().min(1).max(10).multipleOf(0.5)),
  ]),
});
export type Draft = z.input<typeof schema> & {
  ambiguous?: "load" | "reps" | "rpe";
};
export type Entry = z.output<typeof schema>;

const small =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const numbers = [...small, ...tens, "hundred", "point"];
const weight = /^(?:kgs?|kilos?|kilograms?|quilos?|lbs?|pounds?)$/i;
const repLabel = /^(?:reps?|repetitions?)$/i;
const numeric = /^-?\d+(?:\.\d+)?$/;

function normalize(text: string) {
  const tokens = text
    .replace(/\br\.?\s*p\.?\s*e\.?\b/gi, " RPE ")
    .replace(/(RPE\s+\d+),(\d{1,2})(?=\.?\s*$)/, "$1.$2")
    .replace(/([a-z])-([a-z])/gi, "$1 $2")
    // Only a compact fractional part immediately before a weight unit
    // can be a decimal comma. Keep ambiguous digit groups unresolved.
    .replace(/(\d),(\d{1,2})\s*([a-z]+)\b/gi, (all, whole, fraction, unit) =>
      weight.test(unit) ? whole + "." + fraction + " " + unit : all,
    )
    .replace(/,(?!\d)|\.(?=\s|$)/g, " , ")
    .replace(/([a-z]),(?=\d)/gi, "$1 ")
    .replace(/(\d)([a-z])/gi, "$1 $2")
    .trim()
    .split(/\s+/);
  const result: string[] = [];
  let i = 0;
  const peek = () => tokens[i]?.toLowerCase();
  while (i < tokens.length) {
    if (!numbers.includes(peek())) {
      result.push(tokens[i++]);
      continue;
    }
    const start = i;
    let value = 0;
    if (
      small.slice(1, 10).includes(peek()) &&
      tokens[i + 1]?.toLowerCase() === "hundred"
    ) {
      value = small.indexOf(peek()) * 100;
      i += 2;
      if (peek() === "and") i++;
    }
    if (tens.includes(peek())) {
      value += (tens.indexOf(peek()) + 2) * 10;
      i++;
      if (small.slice(1, 10).includes(peek()))
        value += small.indexOf(tokens[i++].toLowerCase());
    } else if (small.includes(peek()))
      value += small.indexOf(tokens[i++].toLowerCase());
    if (start === i) {
      result.push(tokens[i++]);
      continue;
    }
    let num = String(value);
    if (peek() === "point") {
      i++;
      num += ".";
      while (small.slice(0, 10).includes(peek()))
        num += small.indexOf(tokens[i++].toLowerCase());
    }
    result.push(num);
  }
  return result.filter((token) => token !== ",").join(" ");
}

function splitSet(text: string, speech: boolean) {
  const line = normalize(speech ? text.replace(/[!?;:]+(?=\s|$)/g, " ") : text);
  const exercise =
    line.match(/^[a-z][a-z ']*?(?=[^a-z ']|\bRPE\b|$)/i)?.[0].trim() ?? "";
  const rest = line.slice(exercise.length).trim();
  return { exercise: speech ? spokenExercise(exercise) : exercise, rest };
}

export function interpret(
  text: string,
  source: "manual" | "speech" = "manual",
): Draft {
  const speech = source === "speech";
  const { exercise, rest } = splitSet(text, speech);
  const fields = rest ? rest.split(" ") : [];
  const marker = fields.indexOf("RPE");
  // Keep malformed or conflicting RPE visible and invalid. An empty
  // optional field would silently allow confirmation.
  const rpe =
    marker < 0 ? "" : fields.splice(marker).slice(1).join(" ") || "RPE";
  const draft: Draft = { exercise, load: "", unit: "kg", reps: "", rpe };

  // A labelled weight separates the load from the repetition count.
  // Never choose between competing weights or repetition counts.
  const units = fields.filter((token) => weight.test(token));
  const lastUnit = fields.lastIndexOf(units[units.length - 1]);
  const tail = fields.slice(lastUnit + 1);
  if (units.length === 1) {
    if (/^[lp]/i.test(units[0])) draft.unit = "lb";
    if (lastUnit === 1 && numeric.test(fields[0])) draft.load = fields[0];
  }
  if (units.length > 1 || lastUnit > 1) draft.ambiguous = "load";

  const label = tail.at(-1)?.toLowerCase() ?? "";
  const count = tail.at(-2) ?? "";
  const alias =
    speech &&
    spokenRepLabels.has(label) &&
    schema.shape.reps.safeParse(count).success;
  const prefix = tail.slice(0, -2);
  const conflictingReps = prefix.some(
    (token) =>
      repLabel.test(token) ||
      (speech && spokenRepLabels.has(token.toLowerCase())),
  );
  if (conflictingReps || (units.length && prefix.length)) {
    draft.ambiguous = "reps";
  } else if (numeric.test(count) && (repLabel.test(label) || alias)) {
    draft.reps = count;
    // Preserve the legacy "Row 40 10 reps" shorthand only when exact.
    if (!units.length && prefix.length === 1 && numeric.test(prefix[0]))
      draft.load = prefix[0];
    else if (prefix.length) draft.ambiguous = "load";
  }
  if (speech && /\bwraps\b/i.test(rpe)) draft.reps = "";
  if (rpe.includes(" ")) draft.ambiguous = "rpe";
  return draft;
}

// Compare the words even when interpret() could not parse the numeric fields.
// Allow only rep-label variation or omission. Keep explicit units, decimals,
// exercise and RPE in the comparison, including their order.
export function recognitionKey(text: string) {
  const { exercise, rest } = splitSet(text, true);
  return [exercise, rest]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/(\d) (?:reps?|repetitions?|wraps?|raps?|rips?)(?= rpe |$)/, "$1")
    .replace(/\b(?:kilograms?|kilos?|quilos?|kgs?)\b/g, "kg")
    .replace(/\b(?:pounds?|lbs?)\b/g, "lb");
}

export function exerciseKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}
