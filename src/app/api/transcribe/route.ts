import { z } from "zod";
import { formats, maxBytes } from "../../../audio";

export const runtime = "nodejs";

const prompt =
  "Strength training and weightlifting. Bench press, back squat, hack squat, Romanian deadlift, lateral raise, leg press, shoulder press, pull-up, dumbbell curl. Kilograms, pounds, repetitions, reps and RPE.";
const responseSchema = z.object({
  success: z.literal(true),
  result: z.object({ text: z.string().trim().min(1).max(2000) }),
});

function json(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
function fail(status: number) {
  return json({ error: true }, status);
}

function configuration(request: Request) {
  const host = request.headers.get("host") ?? "";
  if (
    process.env.VERCEL_ENV !== "production" &&
    !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
  )
    return "local";
  if (process.env.ENABLE_CLOUDFLARE_WHISPER !== "true") return "disabled";
  const account = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (!account || !/^[a-f0-9]{32}$/i.test(account) || !token)
    return "unconfigured";
  return { account, token };
}
export function GET(request: Request) {
  const config = configuration(request);
  return json({ status: typeof config === "string" ? config : "available" });
}

// Shared across all callers of this local evaluation process.
const attempts: number[] = [];
function limited() {
  const now = Date.now();
  while (attempts[0] <= now - 60000) attempts.shift();
  if (attempts.length >= 10) return true;
  attempts.push(now);
  return false;
}

async function readAudio(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return fail(400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return fail(413);
    }
    chunks.push(value);
  }
  if (!size) return fail(400);
  const bytes = Buffer.concat(chunks);
  const webm = request.headers.get("content-type")!.startsWith("audio/webm");
  if (bytes.length <= (webm ? 4 : 8)) return fail(415);
  if (
    webm
      ? bytes.toString("hex", 0, 4) !== "1a45dfa3"
      : bytes.toString("latin1", 4, 8) !== "ftyp"
  )
    return fail(415);
  return bytes;
}

export async function POST(request: Request) {
  const config = configuration(request);
  if (typeof config === "string") return fail(config === "local" ? 403 : 503);
  const protocol =
    process.env.VERCEL_ENV === "production"
      ? "https:"
      : new URL(request.url).protocol;
  const origin = protocol + "//" + request.headers.get("host");
  if (
    request.headers.get("origin") !== origin ||
    request.headers.get("x-loud-gains") !== "whisper"
  )
    return fail(403);
  if (!formats.includes(request.headers.get("content-type") ?? ""))
    return fail(415);
  if (Number(request.headers.get("content-length")) > maxBytes)
    return fail(413);
  if (process.env.VERCEL_ENV !== "production" && limited()) return fail(429);
  const audio = await readAudio(request).catch(() => fail(400));
  if (audio instanceof Response) return audio;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15000)]);
  try {
    signal.throwIfAborted();
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${config.account}/ai/run/@cf/openai/whisper-large-v3-turbo`,
      {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        signal,
        headers: {
          Authorization: `Bearer ${config.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          audio: audio.toString("base64"),
          task: "transcribe",
          language: "en",
          initial_prompt: prompt,
        }),
      },
    );
    if (!response.ok) {
      if ([401, 403].includes(response.status)) return fail(401);
      if (response.status === 429) return fail(429);
      if ([400, 415, 422].includes(response.status)) return fail(415);
      return fail(502);
    }
    const parsed = responseSchema.safeParse(await response.json());
    if (!parsed.success) return fail(422);
    return json({ text: parsed.data.result.text });
  } catch {
    return fail(signal.aborted ? 504 : 502);
  }
}
