import { test, expect, type Page } from "@playwright/test";

async function open(page: Page, mode: string) {
  await page.addInitScript((mode) => {
    class Mock {
      onresult!: (e: unknown) => void;
      onerror!: (e: unknown) => void;
      onend!: () => void;
      abort() {}
      start() {
        if (mode === "denied" || mode === "network") {
          this.onerror({
            error: mode === "denied" ? "not-allowed" : "network",
          });
          return;
        }
        const report = () =>
          this.onresult({
            results: [
              [
                {
                  transcript:
                    mode === "empty" ? "" : "Squat 100 kg 8 reps RPE nine",
                },
              ],
            ],
          });
        if (mode === "delay") {
          setTimeout(report, 600);
          return;
        }
        report();
        report();
        this.onend();
      }
    }
    Object.assign(window, {
      SpeechRecognition: mode === "unsupported" ? undefined : Mock,
      webkitSpeechRecognition: undefined,
    });
  }, mode);
  await page.goto("/");
  if (mode !== "unsupported")
    await page.getByRole("button", { name: "Record set" }).click();
}
test("manual correction after unsupported voice, discard and undo", async ({
  page,
}) => {
  await open(page, "unsupported");
  await expect(page.getByRole("status")).toHaveText("Voice unavailable");
  await expect(page.getByText(/Type your set above/)).toBeVisible();
  const input = page.getByLabel("Set transcript");
  await input.fill("Curl 12 reps");
  await input.press("Enter");
  const confirm = page.getByText("Confirm set");
  await expect(confirm).toBeDisabled();
  await page.getByText("Edit transcript").click();
  await input.fill("Curl 12 kg 10 reps");
  await input.press("Enter");
  await page.getByText("Discard").click();
  await expect(page.getByText("No sets yet")).toBeVisible();
  await input.fill("Curl 12 reps");
  await input.press("Enter");
  await page.getByLabel("Load").fill("12.5");
  await page.getByLabel("Unit").selectOption("lb");
  await confirm.click();
  await expect(page.getByText(/12.5 lb × 12 reps/)).toBeVisible();
  await page.getByText("Undo").click();
  await expect(page.getByText("No sets yet")).toBeVisible();
});
test("duplicate results and confirmations only save once", async ({ page }) => {
  await open(page, "success");
  await expect(page.getByLabel("RPE")).toHaveValue("9");
  await expect(page.getByText("No sets yet")).toBeVisible();
  await page.getByText("Confirm set").evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expect(page.getByText("1 set", { exact: true })).toBeVisible();
  await expect(page.getByText(/100 kg × 8 reps · RPE 9/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/100 kg × 8 reps · RPE 9/)).toBeVisible();
});
for (const [mode, message] of [
  ["empty", "No speech"],
  ["denied", "denied"],
  ["network", "failed"],
]) {
  test(mode, async ({ page }) => {
    await open(page, mode);
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      message,
    );
    await expect(page.getByLabel("Set transcript")).toBeEnabled();
  });
}
test("cancel ignores delayed result", async ({ page }) => {
  await open(page, "delay");
  await page.getByLabel("Cancel recording").click();
  await page.waitForTimeout(850);
  await expect(page.getByLabel("Set transcript")).toHaveValue("");
});

class Session {
  stops = 0;
  aborts = 0;
  onstart?: () => void;
  onresult!: (e: unknown) => void;
  onend!: () => void;
  onerror!: (e: { error: string }) => void;
  start() {
    window.sessions.push(this);
    this.onstart?.();
  }
  stop() {
    this.stops++;
  }
  abort() {
    this.aborts++;
  }
  report(parts: string[], finals = parts.length, resultIndex = 0) {
    this.onresult({
      resultIndex,
      results: parts.map((transcript, i) =>
        Object.assign([{ transcript }], { isFinal: i < finals }),
      ),
    });
  }
}
declare global {
  interface Window {
    sessions: Session[];
  }
}
async function connected(page: Page, tap = true) {
  await page.addInitScript(
    `window.sessions=[]; window.SpeechRecognition=undefined; window.webkitSpeechRecognition=${Session.toString()}`,
  );
  await page.goto("/");
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 2000));
  if (tap) await page.getByLabel("Record set").click();
}
const bench = ["Bench press", "60 kilograms", "10 repetitions"];
test("pauses and finalized segments wait for finish and late RPE", async ({
  page,
}) => {
  await connected(page);
  for (const [i, delay] of [1000, 2000, 3000, 5000].entries()) {
    await page.evaluate(
      ({ bench, i }) =>
        window.sessions[0].report(
          bench.slice(0, i + 1),
          Math.min(i + 1, 3),
          Math.min(i, 2),
        ),
      { bench, i },
    );
    await page.clock.runFor(delay);
    await expect(
      page.getByRole("status").filter({ hasText: "Listening" }),
    ).toBeVisible({ timeout: 1000 });
    await expect(
      page.getByText(bench.slice(0, i + 1).join(" "), { exact: true }),
    ).toBeVisible();
  }
  expect(await page.evaluate(() => window.sessions[0])).toMatchObject({
    continuous: true,
    interimResults: true,
    lang: "en-US",
    stops: 0,
  });
  await page.evaluate(
    (b) => window.sessions[0].report([...b, "RPE"], 3, 3),
    bench,
  );
  await page.getByLabel("Finish recording").click();
  await page.evaluate((b) => {
    const s = window.sessions[0];
    s.report([...b, "RPE 8"], 4, 3);
    s.onend();
    s.onend();
  }, bench);
  await page.clock.runFor(5000);
  for (const [name, value] of Object.entries({
    Exercise: "Bench press",
    Load: "60",
    Unit: "kg",
    Reps: "10",
    RPE: "8",
  }))
    await expect(page.getByLabel(name)).toHaveValue(value);
  await expect(page.getByText("No sets yet")).toBeVisible();
});
test("interim revisions, removal, repetition and interrupted continuation", async ({
  page,
}) => {
  await connected(page);
  await page.evaluate(() => {
    const s = window.sessions[0];
    s.report(["Bench"], 0);
    s.report(["Bench press", "wrong"], 0);
    s.report(["Bench press"], 1);
    s.report(["Bench press", "press", "extra"], 1, 1);
    s.report(["Bench press", "press"], 1, 2);
    s.onend();
  });
  await expect(page.getByLabel("Set transcript")).toHaveValue(
    "Bench press press",
  );
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.evaluate(() => {
    window.sessions[1].report(["60 kilograms 10 reps"], 0);
    window.sessions[1].onend();
  });
  await page.clock.runFor(300);
  await expect(page.getByLabel("Exercise")).toHaveValue("Bench press press");
  await expect(page.getByLabel("Load")).toHaveValue("60");
});
for (const manual of [true, false])
  test("missing end at duration limit, manual=" + manual, async ({ page }) => {
    await connected(page);
    await page.evaluate((b) => window.sessions[0].report(b, 2), bench);
    await page.clock.runFor(14999);
    if (manual)
      await page.getByLabel("Finish recording").evaluate((el) => {
        (el as HTMLElement).click();
        (el as HTMLElement).click();
      });
    await page.clock.runFor(1);
    expect(await page.evaluate(() => window.sessions[0].stops)).toBe(1);
    await page.clock.runFor(3000);
    await expect(page.getByLabel("Reps")).toHaveValue("10");
    expect(
      await page.evaluate(() => window.sessions.map((s) => s.aborts)),
    ).toEqual([1]);
    await page.getByText("Discard").click();
    await page.evaluate(() => window.sessions[0].onend());
    await page.clock.runFor(500);
    await expect(page.getByLabel("Record set")).toBeVisible();
  });
test("cancel, rapid new recording, stale events and service failure", async ({
  page,
}) => {
  await connected(page);
  await page.evaluate(() => window.sessions[0].report(["Old"]));
  await page.getByLabel("Cancel recording").click();
  await page.getByLabel("Record set").evaluate((el) => {
    (el as HTMLElement).click();
    (el as HTMLElement).click();
  });
  await page.evaluate(() => {
    const [old, current] = window.sessions;
    current.report(["New"], 0);
    old.report(["Stale"]);
    old.onend();
    current.onerror({ error: "network" });
  });
  await page.clock.runFor(18000);
  expect(
    await page.evaluate(() => window.sessions.map((s) => s.aborts)),
  ).toEqual([1, 1]);
  await expect(page.getByLabel("Set transcript")).toHaveValue("New");
  await page.getByText("Edit transcript").click();
  await expect(page.getByLabel("Set transcript")).toBeFocused();
});

test("consecutive recordings keep separate transcripts and require confirmation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await connected(page, false);
  const example = page.getByText("“Bench press, 60 kilos, 10 reps.”", {
    exact: true,
  });
  await expect(
    page.getByRole("heading", { name: "Log your lifts by voice" }),
  ).toBeInViewport();
  await expect(example).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel("Set transcript")).toHaveValue("");
  await expect(
    page.getByText("Or type your set", { exact: true }),
  ).toBeInViewport({
    ratio: 1,
  });
  await expect(page.getByLabel("Review set")).toBeDisabled();
  for (const [i, exercise] of ["Bench press", "Squat"].entries()) {
    if (i) await expect(example).toBeHidden();
    await page.getByLabel("Record set").click();
    await page.evaluate(
      ({ i, exercise }) => {
        window.sessions[i].report([exercise + ", 60 kilograms, 10 reps."]);
      },
      { i, exercise },
    );
    await page.getByLabel("Finish recording").press("Enter");
    await page.evaluate((i) => window.sessions[i].onend(), i);
    await page.clock.runFor(300);
    await expect(page.getByLabel("Exercise", { exact: true })).toHaveValue(
      exercise,
    );
    await expect(page.getByLabel("Reps")).toHaveValue("10");
    await expect(
      page.getByText(i ? "1 set" : "No sets yet", { exact: true }),
    ).toBeVisible();
    await page.getByText("Confirm set").click();
  }
  await expect(page.getByText("2 sets", { exact: true })).toBeVisible();
});

for (const mode of [
  "outside",
  "cancel",
  "limit",
  "interrupt",
  "permission",
  "keyboard",
  "tap",
]) {
  test("mic gesture " + mode, async ({ page }) => {
    await connected(page, false);
    const mic = page.getByLabel("Record set");
    if (mode === "permission")
      await page.evaluate(() => {
        (
          window as unknown as { webkitSpeechRecognition: typeof Session }
        ).webkitSpeechRecognition.prototype.start = function () {
          window.sessions.push(this);
        };
      });
    await mic.focus();
    if (mode === "keyboard") await page.keyboard.down(" ");
    else {
      await mic.hover();
      await page.mouse.down();
    }
    const state = () =>
      page.evaluate(() => window.sessions.map((s) => s.stops));
    expect(await state()).toEqual([0]);
    if (mode === "tap") {
      await page.clock.runFor(100);
      await page.mouse.up();
      await page.clock.runFor(500);
      expect(await state()).toEqual([0]);
      await page.getByLabel("Finish recording").click();
      expect(await state()).toEqual([1]);
      return;
    }
    await page.clock.runFor(350);
    await expect(page.getByText("Release to finish")).toBeVisible();
    if (mode === "cancel") {
      await page
        .getByLabel("Finish recording")
        .dispatchEvent("pointercancel", { pointerId: 1 });
      await page.mouse.up();
      expect(await page.evaluate(() => window.sessions[0].aborts)).toBe(1);
      await expect(page.getByLabel("Record set")).toBeVisible();
      return;
    }
    if (mode === "interrupt") {
      await page.evaluate(() => {
        window.sessions[0].report(["Bench"]);
        window.sessions[0].onend();
      });
      await page.mouse.up();
      await expect(page.getByLabel("Set transcript")).toHaveValue("Bench");
      return;
    }
    if (mode !== "permission")
      await page.evaluate((b) => window.sessions[0].report(b), bench);
    await page.clock.runFor(mode === "limit" ? 14650 : 3000);
    expect(await state()).toEqual([mode === "limit" ? 1 : 0]);
    if (mode === "keyboard") await page.keyboard.up(" ");
    else {
      await page.mouse.move(5, 5);
      await page.mouse.up();
    }
    expect(await state()).toEqual([1]);
    await page.evaluate((b) => {
      const s = window.sessions[0];
      s.onstart?.();
      s.report([...b, "RPE 8"]);
      s.onend();
    }, bench);
    await page.clock.runFor(300);
    await expect(page.getByLabel("RPE")).toHaveValue("8");
    await expect(page.getByText("No sets yet")).toBeVisible();
  });
}

async function manual(page: Page, line: string) {
  const input = page.getByLabel("Set transcript");
  await input.fill(line);
  await input.press("Enter");
  await page.getByText("Confirm set").click();
}
test("resume, persistent undo and separate completed workouts", async ({
  page,
  context,
}) => {
  await open(page, "success");
  await page.getByText("Confirm set").click();
  await expect(page.getByText(/100 kg × 8 reps · RPE 9/)).toBeVisible();
  await manual(page, "SQUAT 80 kg 6 reps");
  await expect(page.getByText(/Set 2 · 80/)).toBeVisible();
  const reopened = await context.newPage();
  await page.close();
  await reopened.goto("/");
  await expect(reopened.getByText(/Set 2 · 80/)).toBeVisible();
  await reopened.getByText("Undo").click();
  await expect(reopened.getByText("1 set", { exact: true })).toBeVisible();
  await reopened.reload();
  await expect(reopened.getByText("1 set", { exact: true })).toBeVisible();
  await expect(reopened.getByText(/100 kg × 8 reps · RPE 9/)).toBeVisible();
  for (const line of [
    "Bench press 40 kg 5 reps",
    "Incline bench press 20 kg 4 reps",
  ]) {
    await reopened.getByText("Finish workout").click();
    await expect(reopened.getByText("No sets yet")).toBeVisible();
    await manual(reopened, line);
    await expect(reopened.getByText("Undo")).toBeVisible();
  }
  await reopened.reload();
  await expect(reopened.getByText(/Set 1 · 20/)).toBeVisible();
  const history = reopened.locator("details");
  await expect(history).toHaveCount(2);
  await history.nth(0).locator("summary").click();
  await history.nth(1).locator("summary").click();
  await expect(history.first()).toContainText("40 kg");
  await expect(history.last()).toContainText("RPE 9");
});
test("discard creates nothing and failed write preserves editable review for retry", async ({
  page,
}) => {
  await open(page, "success");
  await page.getByText("Discard").click();
  await page.reload();
  await expect(page.getByLabel("Set transcript")).toBeEnabled();
  await expect(page.getByText("No sets yet")).toBeVisible();
  await page.evaluate(() => {
    const original = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      const tx = original.apply(this, args);
      if (tx.mode === "readwrite") {
        IDBDatabase.prototype.transaction = original;
        queueMicrotask(() => tx.abort());
      }
      return tx;
    };
  });
  await manual(page, "Curl 12 lb 8 reps");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "not saved",
  );
  await expect(page.getByLabel("Exercise")).toHaveValue("Curl");
  await page.getByText("Confirm set").click();
  await expect(page.getByText(/Set 1 · 12 lb × 8/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Set 1 · 12 lb × 8/)).toBeVisible();
});

test("browser restart restores only confirmed data", async ({
  playwright,
  browserName,
  baseURL,
}, info) => {
  const launch = () =>
    playwright[browserName].launchPersistentContext(
      info.outputPath("profile"),
      {
        ...info.project.use.launchOptions,
        channel: process.env.PW_CHANNEL,
        baseURL,
      },
    );
  const first = await launch();
  try {
    const page = await first.newPage();
    await page.goto("/");
    await manual(page, "Row 50 kg 7 reps");
    await expect(page.getByText(/Set 1 · 50 kg × 7/)).toBeVisible();
    await page.getByLabel("Set transcript").fill("Curl 10 kg 6 reps");
    await page.getByLabel("Set transcript").press("Enter");
    await expect(page.getByText("Confirm set")).toBeVisible();
  } finally {
    await first.close();
  }
  const second = await launch();
  try {
    const page = await second.newPage();
    await page.goto("/");
    await expect(page.getByText(/Set 1 · 50 kg × 7/)).toBeVisible();
    await expect(page.getByText("1 set", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Set transcript")).toHaveValue("");
  } finally {
    await second.close();
  }
});

test("stale tabs cannot overwrite a newer workout", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByText("No sets yet")).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("No sets yet")).toBeVisible();
  await manual(page, "Row 50 kg 7 reps");
  await expect(page.getByText(/Set 1 · 50 kg × 7/)).toBeVisible();
  await manual(other, "Curl 12 kg 8 reps");
  await expect(other.getByText(/Workout changed elsewhere/)).toBeVisible();
  await expect(other.getByText(/Set 1 · 50 kg × 7/)).toBeVisible();
  await other.getByText("Confirm set").click();
  await expect(other.getByText("2 sets", { exact: true })).toBeVisible();
});

test("segmented speech corrects both fields while preserving the quote until confirmation", async ({
  page,
}) => {
  await connected(page);
  await page.evaluate(() => {
    const session = window.sessions[0];
    session.report(["Hockey"]);
    session.report(["Hockey", "squash 72.5 kilograms 10", "wraps RPE 8"], 3, 1);
    session.onend();
  });
  await page.clock.runFor(500);
  await expect(page.locator("blockquote")).toContainText(
    "Hockey squash 72.5 kilograms 10 wraps RPE 8",
  );
  await expect(page.getByLabel("Exercise")).toHaveValue("Hack squat");
  await expect(page.getByLabel("Load")).toHaveValue("72.5");
  await expect(page.getByLabel("Reps")).toHaveValue("10");
  await expect(page.getByLabel("RPE")).toHaveValue("8");
  await expect(page.getByText("Confirm set")).toBeEnabled();
  await expect(page.getByText("No sets yet")).toBeVisible();
  await page.reload();
  await expect(page.getByText("No sets yet")).toBeVisible();
});

test.describe("Portuguese browser locale", () => {
  test.use({ locale: "pt-BR" });
  test("reviews Browser speech and typed English in one session", async ({
    page,
  }) => {
    await connected(page);
    expect(await page.evaluate(() => window.sessions[0])).toMatchObject({
      lang: "pt-BR",
    });
    await page.getByLabel("Finish recording").click();
    await page.evaluate(() => {
      const session = window.sessions[0];
      session.report(["Elevação lateral, 7,5 kg, doze repeticoes, RPE 8,5"]);
      session.onend();
    });
    await page.clock.runFor(1000);
    await expect(page.getByLabel("Exercise")).toHaveValue("Elevação lateral");
    await expect(page.getByLabel("Reps")).toHaveValue("12");
    await expect(page.getByText("Confirm set")).toBeEnabled();
    await page.getByText("Discard", { exact: true }).click();
    await page.getByLabel("Set transcript").fill("Bench press, 60 kg, 10 reps");
    await page.getByLabel("Review set").click();
    await expect(page.getByLabel("Reps")).toHaveValue("10");
    await expect(page.getByText("Confirm set")).toBeEnabled();
  });
});
