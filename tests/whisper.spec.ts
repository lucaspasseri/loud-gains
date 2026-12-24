import { test, expect, type Page } from "@playwright/test";

const quote = "Hot squash, 77.5 kilograms, 13 wraps, RPE 8.5.";
async function setup(page: Page, status = 200, text = quote) {
  let uploads = 0;
  const pending = Promise.withResolvers<void>();
  await page.route("**/api/transcribe", async (route) => {
    const request = route.request();
    if (request.method() === "GET")
      return route.fulfill({ json: { status: "available" } });
    uploads++;
    expect(request.headers()["content-type"]).toContain("audio/webm");
    const signature =
      request.postDataBuffer()?.subarray(0, 4).toString("hex") ??
      (await page.evaluate(
        () =>
          (window as Window & { audioSignature?: Promise<string> })
            .audioSignature,
      ));
    expect(signature).toBe("1a45dfa3");
    await pending.promise;
    await route.fulfill({ status, json: { text } });
  });
  await page.addInitScript(() => {
    // WebKit can omit Blob bodies from intercepted requests. Inspect only the header.
    const send = window.fetch;
    window.fetch = (url, init) => {
      if (init?.body instanceof Blob) {
        const audioSignature = init.body
          .slice(0, 4)
          .arrayBuffer()
          .then((bytes) => new DataView(bytes).getUint32(0).toString(16));
        Object.assign(window, { audioSignature });
      }
      return send(url, init);
    };
    let microphoneRequests = 0;
    Object.assign(window, { microphoneRequests: () => microphoneRequests });
    // Real MediaRecorder with synthetic input. Never open a physical microphone.
    const context = new AudioContext();
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        async getUserMedia() {
          microphoneRequests++;
          await context.resume();
          const source = context.createOscillator();
          const destination = context.createMediaStreamDestination();
          source.connect(destination);
          source.start();
          return destination.stream;
        },
      },
    });
    Object.assign(window, {
      SpeechRecognition: class {
        onstart!: () => void;
        start() {
          this.onstart();
        }
        abort() {}
      },
    });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Whisper" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await expect(page.getByText(/sends completed audio/)).toBeVisible();
  expect(
    await page.evaluate(() =>
      (
        window as Window & { microphoneRequests?: () => number }
      ).microphoneRequests?.(),
    ),
  ).toBe(0);
  expect(uploads).toBe(0);
  return { uploads: () => uploads, respond: pending.resolve };
}
async function tap(page: Page) {
  await page.getByLabel("Record set").click();
  await expect(page.getByRole("status")).toHaveText("Listening");
  await page.waitForTimeout(250);
  await page.getByLabel("Finish recording").click();
}
test("tap, process once, review raw speech, edit and explicitly persist", async ({
  page,
}) => {
  const mock = await setup(page);
  await tap(page);
  await expect(page.getByLabel("Processing recording")).toBeDisabled();
  await expect.poll(mock.uploads).toBe(1);
  mock.respond();
  await expect(page.getByText(quote, { exact: false })).toBeVisible();
  await expect(page.getByText(/Whisper · Stop to review \d+ ms/)).toBeVisible();
  await expect(page.getByLabel("Exercise")).toHaveValue("Hack squat");
  await expect(page.getByLabel("Load")).toHaveValue("77.5");
  await expect(page.getByLabel("Reps")).toHaveValue("13");
  await expect(page.getByLabel("RPE")).toHaveValue("8.5");
  await expect(page.getByText("No sets yet")).toBeVisible();
  await page.getByLabel("Reps").fill("12");
  await page.getByText("Confirm set").click();
  await expect(page.getByText(/77.5 kg × 12 reps/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/77.5 kg × 12 reps/)).toBeVisible();
  expect(mock.uploads()).toBe(1);
});
test("hold and release outside after cancelling first capture", async ({
  page,
}) => {
  const mock = await setup(page);
  await page.getByLabel("Record set").click();
  await page.getByLabel("Cancel recording").click();
  await page.getByLabel("Record set").hover();
  await page.mouse.down();
  await page.getByText("Release to finish").waitFor();
  await page.mouse.move(5, 5);
  await page.mouse.up();
  mock.respond();
  await expect(page.getByText("Confirm set")).toBeEnabled();
  expect(mock.uploads()).toBe(1);
});
test("cancel processing and ignore late results during manual editing", async ({
  page,
}) => {
  const mock = await setup(page);
  await tap(page);
  await expect.poll(mock.uploads).toBe(1);
  await page.getByLabel("Cancel recording").click();
  await page.getByLabel("Set transcript").fill("Curl 20 kg 5 reps");
  mock.respond();
  await page.getByLabel("Set transcript").press("Enter");
  await expect(page.getByLabel("Exercise")).toHaveValue("Curl");
});
test("quota error leaves Whisper selected and Browser usable", async ({
  page,
}) => {
  const mock = await setup(page, 429);
  mock.respond();
  await page.getByLabel("Set transcript").fill("Curl");
  await tap(page);
  await expect(page.getByLabel("Set transcript")).toHaveValue("Curl");
  await expect(page.getByText(/free quota reached/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Whisper" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByLabel("Set transcript").fill("Curl");
  await page.getByText("Record again with Browser").click();
  await expect(page.getByRole("status")).toHaveText("Listening");
  await page.getByLabel("Cancel recording").click();
  await expect(page.getByLabel("Set transcript")).toHaveValue("Curl");
  await expect(page.getByRole("button", { name: "Whisper" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(mock.uploads()).toBe(1);
});
test("disabled integration leaves typing available", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/Whisper is disabled/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Whisper" })).toBeDisabled();
  await page.getByLabel("Set transcript").fill("Curl 10 kg 12 reps");
  await page.getByLabel("Set transcript").press("Enter");
  await expect(page.getByText("Confirm set")).toBeEnabled();
});

test("reported Whisper transcript fills review and saves only on confirmation", async ({
  page,
}) => {
  const raw = "Bench press, 30 quilos, 10 reps.";
  const mock = await setup(page, 200, raw);
  mock.respond();
  await tap(page);
  await expect(page.locator("blockquote")).toHaveText("“" + raw + "”");
  for (const [field, value] of Object.entries({
    Exercise: "Bench press",
    Load: "30",
    Unit: "kg",
    Reps: "10",
    RPE: "",
  }))
    await expect(page.getByLabel(field)).toHaveValue(value);
  await expect(page.getByText("No sets yet")).toBeVisible();
  const confirm = page.getByText("Confirm set");
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByText(/30 kg × 10 reps/)).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("strong").filter({ hasText: "Bench press" }),
  ).toBeVisible();
  await expect(page.getByText(/30 kg × 10 reps/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Whisper" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(mock.uploads()).toBe(1);
});

test("saved engines survive timeout and recovery", async ({ page }) => {
  await setup(page);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Browser").click();
  await page.reload();
  await expect(button("Browser")).toHaveAttribute("aria-pressed", "true");
  await button("Whisper").click();
  await page.route("**/api/transcribe", () => undefined, { times: 1 });
  await page.reload();
  await expect(
    page.getByText(/Whisper unavailable.*Using Browser temporarily/),
  ).toBeVisible({
    timeout: 8000,
  });
  await expect(button("Browser")).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(button("Whisper")).toHaveAttribute("aria-pressed", "true");
});

test("a late availability response respects a newer Browser selection", async ({
  page,
  browserName,
}) => {
  await setup(page);
  const pending = Promise.withResolvers<void>();
  await page.route("**/api/transcribe", async (route) => {
    await pending.promise;
    await route.fulfill({ json: { status: "available" } });
  });
  await page.reload();
  const group = page.getByRole("group", { name: "Speech recognition" });
  const browser = group.getByRole("button", { name: "Browser" });
  const whisper = group.getByRole("button", { name: "Whisper" });
  await expect(whisper).toBeDisabled();
  await browser.click();
  await expect(page.getByRole("status")).toHaveText("Ready");
  pending.resolve();
  await expect(whisper).toBeEnabled();
  await expect(browser).toHaveAttribute("aria-pressed", "true");
  await expect(whisper).toHaveAttribute("aria-pressed", "false");
  await whisper.focus();
  // macOS WebKit uses Option-Tab to include buttons in keyboard navigation.
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(browser).toBeFocused();
});

for (const [text, exercise, load, reps] of [
  ["Supino reto, 45 kg, 10 repetições.", "Supino reto", "45", "10"],
  [
    "Agachamento no rack, 60 quilos, 6 repetições.",
    "Agachamento no rack",
    "60",
    "6",
  ],
  [
    "Puxada com os cotovelos estendidos. 35 quilos, 10 repetições.",
    "Puxada com os cotovelos estendidos",
    "35",
    "10",
  ],
  [
    "Levantamento terra, 40 quilos, 8 repetições.",
    "Levantamento terra",
    "40",
    "8",
  ],
]) {
  test(`Brazilian Portuguese review: ${exercise}`, async ({
    page,
  }, testInfo) => {
    const mock = await setup(page, 200, text);
    await tap(page);
    mock.respond();
    await expect(page.locator("blockquote")).toHaveText(`“${text}”`);
    await expect(page.getByLabel("Exercise")).toHaveValue(exercise);
    await expect(page.getByLabel("Load")).toHaveValue(load);
    await expect(page.getByLabel("Unit")).toHaveValue("kg");
    await expect(page.getByLabel("RPE")).toHaveValue("");
    await expect(page.getByLabel("Reps")).toHaveValue(reps);
    const confirm = page.getByText("Confirm set");
    await expect(confirm).toBeEnabled();
    await expect(page.getByText("No sets yet")).toBeVisible();
    if (exercise !== "Levantamento terra") return;
    await page.getByText("Edit transcript").click();
    const input = page.getByLabel("Set transcript");
    await expect(input).toHaveValue(text);
    await input.fill(text.replace("8", "9"));
    await page.getByLabel("Review set").click();
    await expect(page.getByLabel("Reps")).toHaveValue("9");
    await expect(confirm).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath("review.png") });
    await confirm.click();
    await expect(page.getByText(/40 kg × 9 reps/)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Set \d+ ·/)).toHaveText([/40 kg × 9 reps/]);
  });
}
