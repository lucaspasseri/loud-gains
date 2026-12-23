import { test, expect, type Page } from "@playwright/test";

test.use({
  hasTouch: true,
  reducedMotion: "reduce",
  timezoneId: "America/Sao_Paulo",
});
const day = (page: Page, n: number) =>
  page.clock.setFixedTime(new Date(Date.UTC(2026, 5, n, 14)));
async function log(
  page: Page,
  reps: number,
  load = 60,
  name = "Bench press",
  effort = "",
) {
  const input = page.getByLabel("Set transcript");
  await input.fill(name + " " + load + " kg " + reps + " reps " + effort);
  await expect(page.getByLabel("Review set")).toBeEnabled();
  await input.press("Enter");
  await page.getByText("Confirm set").click();
  await expect(input).toBeVisible();
}
async function capture(page: Page, name: string) {
  if (process.env.PROGRESS_SHOTS)
    await page.screenshot({
      path: process.env.PROGRESS_SHOTS + "/" + name + ".png",
      fullPage: true,
    });
}
test("touch and keyboard comparison, workload and persisted history", async ({
  page,
}) => {
  await day(page, 1);
  await page.goto("/");
  await expect(page.getByText("No sets yet")).toBeVisible();
  const panel = page.getByRole("region", { name: "Exercise progress" });
  await expect(panel).toHaveCount(0);
  await capture(page, "empty-mobile");
  await page.setViewportSize({ width: 1280, height: 940 });
  await capture(page, "empty-desktop");
  await page.setViewportSize({ width: 375, height: 812 });
  await log(page, 10, 60, "Bench press", "RPE 8");
  await expect(panel).toContainText("First session");
  await log(page, 9);
  await log(page, 8);
  await page.getByText("Finish workout").click();
  await day(page, 3);
  await log(page, 5, 100, "Squat");
  await page.getByText("Finish workout").click();
  await day(page, 5);
  await log(page, 10, 60, "Bench press", "RPE 7");
  await log(page, 10);
  await expect(panel).toContainText("20 vs 19 reps");
  await expect(panel.locator("tbody tr")).toHaveCount(3);
  await expect(panel.locator("thead")).toContainText("Jun 1, 2026");
  await panel.getByText("Last workout").tap();
  await expect(panel).toContainText("Squat · 100 kg");
  await panel.getByText("Last workout").tap();
  await panel.getByText("Explore trends").tap();
  await page.getByLabel("Metric").selectOption("volume");
  await expect(panel.getByRole("button", { name: /1,200/ })).toBeVisible();
  await log(page, 9);
  await expect(panel).toContainText("29 vs 27 reps");
  await expect(panel.getByRole("note")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: /1,740/ })).toBeVisible();
  await panel.getByRole("button", { name: /1,620/ }).press("Enter");
  await expect(panel).toContainText("10, 9, 8 reps");
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 375);
  await capture(page, "mobile");
  await page.setViewportSize({ width: 1280, height: 940 });
  await capture(page, "desktop");
  await page.getByLabel("Grouping").selectOption("week");
  await expect(panel).toContainText("3,360");
  await expect(panel).toContainText("6 sets");
  await expect(panel).toContainText("Week so far");
  await page.getByText("Finish workout").click();
  await expect(panel).toHaveCount(0);
  await page.reload();
  await page.getByText("View past progress").click();
  await expect(panel).toContainText("29 vs 27 reps");
  await page.getByLabel("Choose movement").selectOption({ label: "Squat" });
  await expect(panel).toContainText("100 kg × 5");
  await expect(panel).toContainText("First session");
});
test("records only on successful confirmation, same-day navigation and undo", async ({
  page,
}) => {
  await day(page, 5);
  await page.goto("/");
  const panel = page.getByRole("region", { name: "Exercise progress" });
  await log(page, 10);
  await page.getByText("Finish workout").click();
  await log(page, 8, 62.5);
  await expect(panel.getByRole("note")).toHaveText("New weight record");
  await expect(panel.locator("thead")).toContainText("#2");
  await page.getByText("Finish workout").click();
  await log(page, 11);
  await expect(panel.getByRole("note")).toHaveText("New rep record");
  await panel.getByText("Earlier").click();
  await expect(panel.locator("thead")).toContainText("#1");
  await panel.getByText("Later").click();
  await expect(panel.locator("thead")).toContainText("#2");
  await panel.getByText("Explore trends").click();
  await page.getByLabel(/Rep target/).fill("8");
  await expect(panel).toContainText("Best weight for 8+ reps62.5 kg × 8");
  await page.reload();
  await expect(panel).toContainText("Best weight for 11+");
  await expect(panel.getByRole("note")).toHaveCount(0);
  await log(page, 11);
  await expect(panel.getByRole("note")).toHaveCount(0);
  await page.getByText("Undo").click();
  await page.getByText("Undo").click();
  await expect(panel).toHaveCount(0);
  await page.getByText("View past progress").click();
  await expect(panel).toContainText("Best weight for 8+ reps");
  await expect(panel).not.toContainText("60 kg × 11");
});

test("sparse history, alternative weights and chart selection never change a draft", async ({
  page,
}) => {
  await day(page, 1);
  await page.goto("/");
  for (const n of [1, 2, 3, 4, 5]) {
    await day(page, n);
    await log(page, 8, n === 1 ? 62.5 : 60);
    await page.getByText("Finish workout").click();
  }
  await day(page, 22);
  await log(page, 9);
  await page.getByText("Explore trends").click();
  const panel = page.getByRole("region", { name: "Exercise progress" });
  const input = page.getByLabel("Set transcript");
  await input.fill("Bench press 100 kg 15 reps");
  await panel.getByText("Older").tap();
  await panel.getByLabel("Chart weight").selectOption({ label: "62.5 kg" });
  await panel.getByRole("button", { name: /Jun 1.*#1/ }).press("Space");
  await expect(panel.locator("thead")).toContainText("#1");
  await expect(panel).toContainText("Best weight for 9+ reps60 kg × 9");
  await expect(input).toHaveValue("Bench press 100 kg 15 reps");
  await panel.getByText("Latest trends").tap();
  await expect(panel.locator("thead")).toContainText("#5");
  await panel.getByLabel("Metric").selectOption("load");
  await panel.getByLabel("Grouping").selectOption("week");
  await panel.getByRole("button", { name: /Jun 8/ }).tap();
  await expect(panel).toContainText("No sessions logged");
  await panel.getByLabel("Metric").selectOption("sets");
  await expect(panel.getByRole("button", { name: /5 sets/ })).toBeVisible();
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 375);
});

test("unit filtering and browsing leave a live recording intact", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("loud-gains.engine", "Browser");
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
  await log(page, 10);
  await page.getByLabel("Set transcript").fill("Bench press 60 lb 12 reps");
  await page.getByLabel("Set transcript").press("Enter");
  await page.getByText("Confirm set").click();
  await page.getByLabel("Record set").tap();
  await expect(page.getByRole("status")).toHaveText("Listening");
  const panel = page.getByRole("region", { name: "Exercise progress" });
  await panel.getByText("Explore trends").tap();
  await panel.getByLabel("Metric").selectOption("volume");
  await expect(panel).toContainText("720 lb·reps");
  await panel.getByLabel("Chart weight").selectOption({ label: "kg" });
  await expect(panel).toContainText("600 kg·reps");
  await expect(page.getByRole("status")).toHaveText("Listening");
  await page.getByLabel("Cancel recording").tap();
  await expect(page.getByLabel("Set transcript")).toHaveValue("");
  await expect(panel.locator("tbody tr")).toHaveCount(2);
});

test("finished bench session stays in history until a new confirmation", async ({
  page,
}) => {
  await page.goto("/");
  const panel = page.getByRole("region", { name: "Exercise progress" });
  await log(page, 10);
  await panel.getByText("Explore trends").click();
  await expect(page.getByLabel("Metric")).toBeVisible();
  await page.getByText("Finish workout").click();
  await expect(page.getByText("No sets yet")).toBeVisible();
  await expect(panel).toHaveCount(0, { timeout: 1500 });
  await page.reload();
  await expect(page.getByText("Workout history")).toBeVisible();
  await expect(panel).toHaveCount(0);
  const row = page.getByText(/60 kg × 10 reps/);
  await expect(row).toBeHidden();
  await page.locator("summary").click();
  await expect(row).toBeVisible();
  await page.locator("summary").click();
  await log(page, 9);
  await expect(panel).toContainText("9 vs 10 reps");
  await expect(panel.getByRole("note")).toHaveCount(0);
  await expect(page.getByLabel("Metric")).toHaveCount(0);
  await page.reload();
  await expect(panel).toContainText("9 vs 10 reps");
  await page.getByText("Undo").click();
  await expect(panel).toHaveCount(0);
});

test("failed finish keeps the active set and expanded chart", async ({
  page,
}) => {
  await page.goto("/");
  await log(page, 10);
  await page.getByText("Explore trends").click();
  await page.getByLabel("Metric").selectOption("volume");
  await page.evaluate(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = () => {
      IDBFactory.prototype.open = open;
      throw new DOMException("Blocked", "SecurityError");
    };
  });
  await page.getByText("Finish workout").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Changes not saved",
  );
  await expect(page.getByLabel("Metric")).toHaveValue("volume");
  await expect(page.getByText("Undo")).toBeEnabled();
  await page.getByText("Finish workout").click();
  await expect(page.getByText("No sets yet")).toBeVisible();
});
