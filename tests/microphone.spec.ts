import { expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    capture: {
      mode: "deny" | "grant" | "pending";
      requests: number;
      starts: number;
      stops: number;
      grant?: () => void;
    };
  }
}
async function setup(page: Page) {
  let posts = 0;
  await page.route("**/api/transcribe", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { status: "available" } });
    posts++;
    return route.fulfill({ json: { text: "Bench press, 60 kg, 10 reps" } });
  });
  await page.addInitScript(() => {
    window.capture = { mode: "deny", requests: 0, starts: 0, stops: 0 };
    const state = window.capture;
    Object.defineProperty(navigator, "permissions", { value: undefined });
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        async getUserMedia() {
          state.requests++;
          if (state.mode === "deny")
            throw new DOMException("", "NotAllowedError");
          if (state.mode === "pending")
            await new Promise<void>((resolve) => (state.grant = resolve));
          return {
            getTracks: () => [1, 2].map(() => ({ stop: () => state.stops++ })),
          };
        },
      },
    });
    Object.assign(window, {
      SpeechRecognition: class {},
      MediaRecorder: class {
        static isTypeSupported() {
          return true;
        }
        ondataavailable!: (event: { data: Blob }) => void;
        onstop!: () => void;
        start() {
          state.starts++;
        }
        stop() {
          this.ondataavailable({ data: new Blob(["mock"]) });
          this.onstop();
        }
      },
    });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Whisper" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const counts = async () => [
    ...(await page.evaluate(() => [
      window.capture.requests,
      window.capture.starts,
      window.capture.stops,
    ])),
    posts,
  ];
  expect(await counts()).toEqual([0, 0, 0, 0]);
  return counts;
}
const ready = "Microphone ready. Tap or hold to record.";
test("denial, continued denial and retry without Permissions API, then a single recording", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const counts = await setup(page);
  await page.getByLabel("Record set").click();
  await expect(page.getByText(/Microphone access denied/)).toBeVisible();
  await expect(page.getByText("Record again with Browser")).toHaveCount(0);
  const button = page.getByRole("button", {
    name: "Microphone help",
    exact: true,
  });
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveCount(0);
  const shot = async (name: string) => {
    if (process.env.MIC_SHOTS)
      await page.screenshot({
        path: process.env.MIC_SHOTS + "/" + name + ".png",
      });
  };
  await shot("denial");
  await button.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await page.getByLabel("Open microphone help").press("Enter");
  await dialog.getByText("Safari on iPhone").click();
  await dialog.getByText("Chrome on iPhone").click();
  await dialog.getByText("Other browsers").click();
  await dialog.getByText("Type instead").scrollIntoViewIfNeeded();
  await expect(dialog.getByText("Type instead")).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByText("Try microphone again")).toBeInViewport({
    ratio: 1,
  });
  await shot("help");
  expect(await counts()).toEqual([1, 0, 0, 0]);
  const retry = dialog.getByText("Try microphone again");
  await retry.click();
  await expect(dialog.getByText(/Still blocked/)).toBeVisible();
  await expect(dialog.getByText(/Website Settings/)).toBeVisible();
  expect(await counts()).toEqual([2, 0, 0, 0]);
  await page.evaluate(() => (window.capture.mode = "grant"));
  await retry.click();
  await expect(page.getByText(ready)).toBeVisible();
  await expect(page.getByLabel("Record set")).toBeFocused();
  await shot("recovery");
  expect(await counts()).toEqual([3, 0, 2, 0]);
  await page.getByLabel("Record set").click();
  await expect(page.getByRole("status")).toHaveText("Listening");
  await page.getByLabel("Finish recording").click();
  await expect(page.getByLabel("Load")).toHaveValue("60");
  expect(await counts()).toEqual([4, 1, 4, 1]);
});
test("typing preserves the draft and ignores a late retry grant", async ({
  page,
}) => {
  const counts = await setup(page);
  const input = page.getByLabel("Set transcript");
  await input.fill("Bench press, 60 kg, ");
  await page.getByLabel("Record set").click();
  await page.getByText("Microphone help", { exact: true }).click();
  await page.evaluate(() => (window.capture.mode = "pending"));
  await page.getByText("Try microphone again").click();
  await page.getByText("Type instead", { exact: true }).click();
  await page.evaluate(() => window.capture.grant!());
  await expect.poll(counts).toEqual([2, 0, 2, 0]);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("Bench press, 60 kg, ");
  await expect(page.getByLabel("Open microphone help")).toBeVisible();
  await expect(page.getByRole("button", { name: "Whisper" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
test("release before a late grant never records", async ({ page }) => {
  const counts = await setup(page);
  await page.evaluate(() => (window.capture.mode = "pending"));
  await page.getByLabel("Record set").press("Space", { delay: 400 });
  await page.evaluate(() => window.capture.grant!());
  await expect.poll(counts).toEqual([1, 0, 2, 0]);
  await expect(page.getByRole("status")).toHaveText("Error");
});
