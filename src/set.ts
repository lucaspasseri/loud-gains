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
export type Draft = z.input<typeof schema>;
export type Entry = z.output<typeof schema>;

const small =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const numbers = [...small, ...tens, "hundred", "point"];
function normalize(text: string) {
  const tokens = text
    .replace(/r\.?\s*p\.?\s*e\.?\b/gi, " RPE ")
    .replace(/([a-z])-([a-z])/gi, "$1 $2")
    .replace(/[,]|\.(?!\d)/g, " ")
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
  return result.join(" ");
}

function splitSet(text: string, speech: boolean) {
  const line = normalize(speech ? text.replace(/[!?;:]+(?=\s|$)/g, " ") : text);
  const exercise = line.match(/^[a-z][a-z ']*(?=\d|$)/i)?.[0].trim() ?? "";
  const rest = line.slice(exercise.length).trim();
  return { exercise: speech ? spokenExercise(exercise) : exercise, rest };
}

export function interpret(
  text: string,
  source: "manual" | "speech" = "manual",
): Draft {
  const speech = source === "speech";
  const { exercise, rest } = splitSet(text, speech);
  let match = rest.match(
    /^(?:(\d+(?:\.\d+)?)\s+(?:(kg[s]?|kilos?|kilograms?|lbs?|pounds?)(?:\s+|$))?)?(?:(\d+) ([a-z]+))?(?: RPE (\d+(?:\.\d+)?))?$/i,
  );
  const label = match?.[4]?.toLowerCase();
  if (label && !/^(?:reps?|repetitions?)$/.test(label)) {
    const validAlias =
      speech &&
      spokenRepLabels.has(label) &&
      schema.shape.reps.safeParse(match?.[3]).success;
    if (!validAlias) match = null;
  }
  return {
    exercise,
    load: match?.[1] ?? "",
    unit: /^[lp]/i.test(match?.[2] ?? "") ? "lb" : "kg",
    reps: match?.[3] ?? "",
    rpe: match?.[5] ?? "",
  };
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
    .replace(/\b(?:kilograms?|kilos?|kgs?)\b/g, "kg")
    .replace(/\b(?:pounds?|lbs?)\b/g, "lb");
}

export function exerciseKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}
