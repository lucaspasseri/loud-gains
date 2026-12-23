import { test, expect, type Page } from "@playwright/test";

const entry = "Bench press, 30 quilos, 10 reps.";
async function typeSet(page: Page) {
  const input = page.getByLabel("Set transcript");
  await input.fill(entry);
  await expect(input).toHaveValue(entry);
}

for (const mode of [
  "missing microphone",
  "insecure context",
  "throwing recorder",
  "offline",
  "timeout",
]) {
  test("manual entry with " + mode, async ({ page }) => {
    await page.addInitScript((mode) => {
      Object.assign(window, {
        SpeechRecognition: undefined,
        webkitSpeechRecognition: undefined,
      });
      if (mode === "insecure context")
        Object.defineProperty(window, "isSecureContext", { value: false });
      Object.defineProperty(navigator, "mediaDevices", {
        value:
          mode === "missing microphone"
            ? undefined
            : {
                getUserMedia() {
                  throw new Error();
                },
              },
      });
      Object.defineProperty(window, "MediaRecorder", {
        value: {
          isTypeSupported() {
            if (mode === "throwing recorder") throw new Error();
            return true;
          },
        },
      });
      localStorage.setItem("loud-gains.engine", "Whisper");
    }, mode);
    await page.route("**/api/transcribe", (route) =>
      mode === "timeout" ? undefined : route.abort(),
    );
    await page.goto("/");
    await typeSet(page);
    await expect(
      page.getByText(/Whisper (needs microphone|unavailable)/),
    ).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole("button", { name: "Browser" })).toBeDisabled();
    await expect(page.getByLabel("Record set")).toBeDisabled();
    await page.getByLabel("Review set").click();
    await expect(page.getByText("Confirm set")).toBeEnabled();
  });
}

test("storage failure warns and retry preserves typed input", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = () => {
      indexedDB.open = open;
      throw new DOMException("Blocked", "SecurityError");
    };
  });
  await page.goto("/");
  await expect(page.getByText(/Your text is unsaved/)).toBeVisible();
  await typeSet(page);
  await page.getByLabel("Review set").click();
  await expect(page.getByText("Confirm set")).toBeDisabled();
  await page.getByText("Retry").click();
  await expect(page.getByText("Confirm set")).toBeEnabled();
});

test("stalled restore times out and late response cannot replace a retry", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = () => {
      indexedDB.open = open;
      const pending = {} as IDBOpenDBRequest;
      Object.assign(window, {
        finishRestore() {
          let closed = false;
          let read = false;
          Object.defineProperty(pending, "result", {
            value: {
              close() {
                closed = true;
              },
              transaction() {
                read = true;
              },
            },
          });
          pending.onsuccess?.(new Event("success"));
          return closed && !read;
        },
      });
      return pending;
    };
  });
  await page.goto("/");
  await typeSet(page);
  await expect(page.getByText(/Restoring workout/)).toBeVisible();
  await page.getByLabel("Review set").click();
  await expect(page.getByText("Confirm set")).toBeDisabled();
  await page.getByText("Retry").click({ timeout: 11000 });
  await page.getByText("Confirm set").click();
  await expect(page.getByText(/30 kg × 10 reps/)).toBeVisible();
  const closed = await page.evaluate(() =>
    (
      window as Window & typeof globalThis & { finishRestore(): boolean }
    ).finishRestore(),
  );
  expect(closed).toBe(true);
  await expect(page.getByText("1 set", { exact: true })).toBeVisible();
});

test("preference storage exceptions leave engine selection usable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("blocked");
      },
    });
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia() {} },
    });
    Object.defineProperty(window, "MediaRecorder", {
      value: { isTypeSupported: () => true },
    });
  });
  await page.route("**/api/transcribe", (route) =>
    route.fulfill({ json: { status: "available" } }),
  );
  await page.goto("/");
  const whisper = page.getByRole("button", { name: "Whisper" });
  await whisper.click();
  await expect(whisper).toHaveAttribute("aria-pressed", "true");
  await typeSet(page);
});

test("delayed restoration preserves the existing workout and the new draft", async ({
  page,
}) => {
  await page.goto("/");
  await typeSet(page);
  await page.getByLabel("Review set").click();
  await page.getByText("Confirm set").click();
  await expect(page.getByText(/30 kg × 10 reps/)).toBeVisible();
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (...args) => {
      indexedDB.open = open;
      const request = open(...args);
      request.addEventListener("success", (event) => {
        event.stopImmediatePropagation();
        Object.assign(window, {
          resumeRestore: () => request.onsuccess?.(event),
        });
      });
      return request;
    };
  });
  await page.reload();
  await page.getByLabel("Set transcript").fill("Bench press 40 kg 6 reps");
  await page.getByLabel("Review set").click();
  const confirm = page.getByText("Confirm set");
  await expect(confirm).toBeDisabled();
  await page.waitForFunction(() => "resumeRestore" in window);
  await page.evaluate(() =>
    (
      window as Window & typeof globalThis & { resumeRestore(): void }
    ).resumeRestore(),
  );
  await expect(page.getByText("Set 2", { exact: true })).toBeVisible();
  await confirm.click();
  await expect(page.getByText(/30 kg × 10 reps/)).toBeVisible();
  await expect(page.getByText(/40 kg × 6 reps/)).toBeVisible();
});
