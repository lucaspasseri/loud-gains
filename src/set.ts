import { z } from "zod";
import { spokenExercise, spokenRepLabels } from "./speechVocabulary";

const positive = z
  .string()
  .regex(/^\d+(?:\.\d+)?$/)
  .transform(Number)
  .pipe(z.number().positive().max(Number.MAX_SAFE_INTEGER));
export const schema = z.object({
  exercise: z.string().trim().regex(/\p{L}/u),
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
const ptSmall =
  "zero um dois tres quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove".split(
    " ",
  );
const ptTens =
  "vinte trinta quarenta cinquenta sessenta setenta oitenta noventa".split(" ");
const ptHundreds =
  "cem duzentos trezentos quatrocentos quinhentos seiscentos setecentos oitocentos novecentos".split(
    " ",
  );
const numbers = new Map<string, number>([
  ["uma", 1],
  ["duas", 2],
  ["catorze", 14],
  ["cento", 100],
]);
for (const words of [small, ptSmall])
  words.forEach((word, i) => numbers.set(word, i));
for (const words of [tens, ptTens])
  words.forEach((word, i) => numbers.set(word, (i + 2) * 10));
ptHundreds.forEach((word, i) => numbers.set(word, (i + 1) * 100));

const weight =
  /^(?:kgs?|kilos?|kilograms?|quilos?|quilogramas?|lbs?|pounds?)$/i;
const repLabel = /^(?:reps?|repetitions?|repeticao|repeticoes)$/i;
const numeric = /^-?\d+(?:\.\d+)?$/;

function fold(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function normalize(text: string) {
  const tokens = fold(text)
    .replace(/\br\.?\s*p\.?\s*e(?=\b|\d)\.?/g, " RPE ")
    .replace(/RPE\s*:\s*/g, "RPE ")
    .replace(/(RPE\s+\d+),(\d{1,2})(?=[.!?]?\s*$)/, "$1.$2")
    .replace(/([a-z])-([a-z])/g, "$1 $2")
    // A decimal comma belongs to the labelled quantity, never two fields.
    .replace(/(\d),(\d{1,2})\s*([a-z]+)\b/g, (all, whole, fraction, unit) =>
      weight.test(unit) ? whole + "." + fraction + " " + unit : all,
    )
    .replace(/,(?!\d)|\.(?=\s|$)|[!?;:()[\]"“”]+/g, " , ")
    .replace(/([a-z]),(?=\d)/gi, "$1 ")
    .replace(/(\d)([a-z])/gi, "$1 $2")
    .trim()
    .split(/\s+/);
  const result: string[] = [];
  let i = 0;
  const next = () => numbers.get(tokens[i]) ?? -1;
  while (i < tokens.length) {
    let value = next();
    const word = tokens[i++];
    if (value < 0) {
      result.push(word);
      continue;
    }
    if (value > 0 && value < 10 && tokens[i] === "hundred") {
      value *= 100;
      i++;
      if (tokens[i] === "and") i++;
    } else if (value >= 100 && tokens[i] === "e") i++;
    if (value >= 100 && next() > 0 && next() < 100) {
      value += next();
      i++;
    }
    if (value % 100 >= 20 && value % 10 === 0) {
      if (
        tokens[i] === "e" &&
        ptTens.includes(tokens[i - 1]) &&
        (numbers.get(tokens[i + 1]) ?? 10) < 10
      )
        i++;
      if (next() > 0 && next() < 10) {
        value += next();
        i++;
      }
    }
    let num = String(value);
    if (tokens[i] === "point" || tokens[i] === "virgula") {
      i++;
      num += ".";
      while (next() >= 0 && next() < 10) {
        num += next();
        i++;
      }
    }
    result.push(num);
  }
  return result.filter((token) => token !== ",").join(" ");
}

function splitSet(text: string, speech: boolean) {
  // Locate quantities in the original string so accent folding and number
  // conversion cannot change the displayed name or its history key.
  let boundary = text.length;
  for (const match of text.matchAll(/-?\.?\d+|[\p{L}\p{M}]+/gu)) {
    const word = fold(match[0]);
    const suffix = text.slice(match.index + match[0].length);
    if (/^\s*(?:graus?\b|degrees?\b|°)/i.test(suffix)) continue;
    // Keep number words in names such as "one-arm row" or "com uma mão".
    if (numbers.has(word)) {
      const following = fold(
        suffix.match(/^[\s-]+([\p{L}\p{M}]+)/u)?.[1] ?? "",
      );
      if (
        following &&
        !numbers.has(following) &&
        !weight.test(following) &&
        !repLabel.test(following) &&
        !spokenRepLabels.has(following) &&
        !/^(hundred|point|virgula|e|ou|or|rpe)$/.test(following)
      )
        continue;
    }
    if (
      /\d/.test(word) ||
      numbers.has(word) ||
      word === "rpe" ||
      word === "menos" ||
      word === "minus" ||
      (word === "r" && /^\.?\s*p\.?\s*e\b/i.test(suffix))
    ) {
      boundary = match.index;
      break;
    }
  }
  const exercise = text
    .slice(0, boundary)
    .replace(/[\s,.;:!?]+$/g, "")
    .replace(/\s+com$/i, "")
    .trim()
    .replace(/\s+/g, " ");
  return {
    exercise: speech ? spokenExercise(exercise) : exercise,
    rest: normalize(text.slice(boundary)),
  };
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
  if (units.length && tail[0] === "e") tail.shift();
  if (units.length === 1) {
    if (/^[lp]/i.test(units[0])) draft.unit = "lb";
    if (lastUnit === 1 && numeric.test(fields[0])) draft.load = fields[0];
  }
  if (units.length > 1 || lastUnit > 1) draft.ambiguous = "load";

  const label = tail.at(-1)?.toLowerCase() ?? "";
  const rawCount = tail.at(-2) ?? "";
  const count = units.length
    ? rawCount.replace(/^(\d+),(\d+)$/, "$1.$2")
    : rawCount;
  const alias =
    speech &&
    spokenRepLabels.has(label) &&
    schema.shape.reps.safeParse(count).success;
  const prefix = tail.slice(0, -2);
  const conflictingReps = prefix.some(
    (token) =>
      /^(ou|or)$/.test(token) ||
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
    .replace(
      /(\d) (?:reps?|repetitions?|repeticao|repeticoes|wraps?|raps?|rips?)(?= rpe |$)/,
      "$1",
    )
    .replace(/\b(?:kilograms?|kilos?|quilos?|quilogramas?|kgs?)\b/g, "kg")
    .replace(/\b(?:pounds?|lbs?)\b/g, "lb");
}

export function exerciseKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}
