import { expect, test, type Page } from "@playwright/test";

/** "זמן" of tasks: one LTR label, per-day hours, edit window, "ימים" — Hebrew, Arabic and dark mode. */

async function noPageOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
}

test.describe("task time column", () => {
  test("labels, LTR clocks, edit window and days list", async ({ page }, info) => {
    await page.goto("/dev/task-time-harness");
    await expect(page.getByTestId("task-time-harness")).toBeVisible();

    const sidur = page.getByTestId("row-t-sidur");
    const text = sidur.getByTestId("task-time-text");
    await expect(text).toHaveText("09:00–13:00 · 4:00");
    expect(await text.evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");
    await expect(sidur.getByTestId("task-time-changed")).toHaveText("שונה להיום");
    await expect(sidur.locator("td").nth(1)).toHaveText("15/12/2026");

    await expect(page.getByTestId("row-t-once").getByTestId("task-time-text")).toHaveText("11:00–12:30 · 1:30");
    await expect(page.getByTestId("row-t-start").getByTestId("task-time-text")).toHaveText("08:00");
    await expect(page.getByTestId("row-t-none").getByTestId("task-time-text")).toHaveText("—");
    await expect(page.getByTestId("row-t-none").getByTestId("task-time-edit")).toHaveCount(0);
    await expect(page.getByTestId("row-t-once").getByTestId("task-time-changed")).toHaveCount(0);

    // Days: today with its own hours, yesterday with the series' hours and "בוצע".
    const days = page.getByTestId("task-day-row");
    await expect(days.first()).toContainText("15/12/2026");
    await expect(days.first().getByTestId("task-time-text")).toHaveText("09:00–13:00 · 4:00");
    await expect(days.first()).toContainText("לא בוצע");
    await expect(days.nth(1).getByTestId("task-time-text")).toHaveText("08:00–15:30 · 7:30");
    await expect(days.nth(1)).toContainText("בוצע");
    await expect(days.nth(1).getByTestId("task-time-changed")).toHaveCount(0);

    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/task-time-${info.project.name}-light.png`, fullPage: true });

    // The small "עריכת שעות" window from the table.
    const dialog = page.getByTestId("task-times-dialog");
    // Dev server: the first click can land before the page is interactive — retry until the window opens.
    await expect(async () => {
      await sidur.getByTestId("task-time-edit").click();
      await expect(dialog).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await expect(dialog.getByTestId("task-times-start")).toHaveValue("09:00");
    await expect(dialog.getByTestId("task-times-end")).toHaveValue("13:00");
    await expect(dialog.getByText("רק להיום")).toBeVisible();
    await expect(dialog.getByText("לכל הימים הבאים")).toBeVisible();
    await expect(dialog.getByTestId("task-times-scope-day")).toBeChecked();
    await page.screenshot({ path: `test-results/task-time-${info.project.name}-dialog.png` });
    await dialog.getByRole("button", { name: "ביטול" }).click();
    await expect(dialog).toBeHidden();

    // A past day from the list edits that day ("רק ליום 14/12/2026").
    await days.nth(1).getByRole("button").click();
    await expect(page.getByText("רק ליום")).toBeVisible();
    await expect(page.getByTestId("task-times-start")).toHaveValue("08:00");

    // Dark mode.
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/task-time-${info.project.name}-dark.png`, fullPage: true });
    await noPageOverflow(page);
  });

  test("Arabic keeps the clocks LTR", async ({ page }, info) => {
    await page.goto("/dev/task-time-harness");
    await page.evaluate(() => window.localStorage.setItem("wego.language", "ar"));
    await page.reload();
    const sidur = page.getByTestId("row-t-sidur");
    await expect(sidur.getByTestId("task-time-changed")).toHaveText("تغيّر لليوم");
    const text = sidur.getByTestId("task-time-text");
    await expect(text).toHaveText("09:00–13:00 · 4:00");
    expect(await text.evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/task-time-${info.project.name}-ar.png`, fullPage: true });
  });
});
