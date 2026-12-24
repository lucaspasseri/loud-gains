import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { maxBytes } from "../../../audio";

const account = "a".repeat(32);
const upstream = vi.fn();
const audio = new Uint8Array([26, 69, 223, 163, 1, 2, 3, 4]);
function request(body: BodyInit = audio, headers = {}, signal?: AbortSignal) {
  return new Request("http://localhost:3000/api/transcribe", {
    method: "POST",
    body,
    signal,
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "x-loud-gains": "whisper",
      "content-type": "audio/webm;codecs=opus",
      ...headers,
    },
  });
}
let route: typeof import("./route");
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("ENABLE_CLOUDFLARE_WHISPER", "true");
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", account);
  vi.stubEnv("CLOUDFLARE_API_TOKEN", "test-token");
  vi.stubGlobal("fetch", upstream.mockReset());
  route = await import("./route");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
test.each([
  ["ENABLE_CLOUDFLARE_WHISPER", "disabled"],
  ["CLOUDFLARE_ACCOUNT_ID", "unconfigured"],
  ["CLOUDFLARE_API_TOKEN", "unconfigured"],
])("fails closed without %s", async (key, status) => {
  vi.stubEnv(key, "");
  expect(await route.GET(request()).json()).toEqual({ status });
  expect((await route.POST(request())).status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});
test("rejects foreign, empty, oversized and mislabeled requests before inference", async () => {
  for (const [req, status] of [
    [request(audio, { host: "example.com" }), 403],
    [request(audio, { origin: "https://example.com" }), 403],
    [request(audio, { "x-loud-gains": "" }), 403],
    [request(audio, { "content-type": "video/mp4" }), 415],
    [request(audio, { "content-type": "audio/mp4" }), 415],
    [request(""), 400],
    [request(audio.slice(0, 4)), 415],
    [request("0000ftyp", { "content-type": "audio/mp4" }), 415],
    [request(audio, { "content-type": "multipart/form-data" }), 415],
    [request(new Uint8Array(maxBytes + 1)), 413],
    [request(audio, { "content-length": String(maxBytes + 1) }), 413],
  ] as const)
    expect((await route.POST(req)).status).toBe(status);
  expect(upstream).not.toHaveBeenCalled();
});
test("sends one fixed Turbo JSON request and returns only uncached text", async () => {
  const text = "Hot squash 77.5 kilograms 13 wraps RPE 8.5";
  upstream.mockResolvedValue(
    Response.json({
      success: true,
      result: { text, words: [] },
      extra: "private",
    }),
  );
  expect(await route.GET(request()).json()).toEqual({ status: "available" });
  const response = await route.POST(request());
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ text });
  expect(upstream).toHaveBeenCalledTimes(1);
  const [url, init] = upstream.mock.calls[0];
  expect(url).toBe(
    `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/openai/whisper-large-v3-turbo`,
  );
  expect(init).toMatchObject({
    method: "POST",
    cache: "no-store",
    headers: {
      Authorization: "Bearer test-token",
      "Content-Type": "application/json",
    },
  });
  expect(JSON.parse(init.body)).toEqual({
    audio: Buffer.from(audio).toString("base64"),
    language: "en",
    task: "transcribe",
    initial_prompt: expect.stringMatching(/hack squat.*reps and RPE/),
  });
  expect(JSON.parse(init.body).initial_prompt).not.toMatch(/\d/);
});
test.each([401, 403, 429, 500])(
  "sanitizes provider HTTP %i without retry",
  async (status) => {
    upstream.mockResolvedValue(new Response("sensitive", { status }));
    const response = await route.POST(request());
    expect(response.status).toBe(
      status === 500 ? 502 : status === 403 ? 401 : status,
    );
    expect(await response.json()).toEqual({ error: true });
    expect(upstream).toHaveBeenCalledTimes(1);
  },
);
test.each([
  {},
  { success: true, result: { text: " " } },
  { success: false, result: { text: "wrong" } },
])("rejects invalid response %j", async (body) => {
  upstream.mockResolvedValue(Response.json(body));
  expect((await route.POST(request())).status).toBe(422);
});
test("handles network failure, deadline and client abort", async () => {
  upstream.mockRejectedValue(new Error("private"));
  expect((await route.POST(request())).status).toBe(502);
  expect(
    (await route.POST(request(audio, {}, AbortSignal.abort()))).status,
  ).toBe(504);
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
  expect((await route.POST(request())).status).toBe(504);
  expect(upstream).toHaveBeenCalledTimes(1);
});
test("limits even valid MP4 submissions across callers", async () => {
  upstream.mockImplementation(() =>
    Response.json({ success: true, result: { text: "hello" } }),
  );
  for (let i = 0; i < 11; i++) {
    const result = await route.POST(
      request("0000ftypmp42", { "content-type": "audio/mp4" }),
    );
    expect(result.status).toBe(i === 10 ? 429 : 200);
  }
  expect(upstream).toHaveBeenCalledTimes(10);
});

test("public production checks never infer and uploads require same HTTPS origin", async () => {
  const headers = { host: "example.com", origin: "https://example.com" };
  vi.stubEnv("VERCEL_ENV", "preview");
  expect((await route.POST(request(audio, headers))).status).toBe(403);
  vi.stubEnv("VERCEL_ENV", "production");
  expect(await route.GET(request(audio, headers)).json()).toEqual({
    status: "available",
  });
  expect(
    (
      await route.POST(
        request(audio, { ...headers, origin: "http://example.com" }),
      )
    ).status,
  ).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
  upstream.mockResolvedValue(new Response(null, { status: 429 }));
  expect((await route.POST(request(audio, headers))).status).toBe(429);
  expect(upstream).toHaveBeenCalledTimes(1);
});
