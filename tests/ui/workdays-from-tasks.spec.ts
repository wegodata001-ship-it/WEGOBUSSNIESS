import { expect, test, type Page } from "@playwright/test";

/** Work days "by the tasks" before the attendance clock start — Hebrew, Arabic, dark mode, no page overflow. */

async function noPageOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
}

/** The API calls answered in the browser: nothing reaches a server or Firebase. */
async function mockApi(page: Page, saved: unknown[], manager = true) {
  let override: string | null = null;
  await page.route("**/api/attendance/clock-start**", async (route) => {
    if (!manager) {
      await route.fulfill({ status: 403, json: { error: "FORBIDDEN" } });
      return;
    }
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { clockStart: string | null };
      saved.push(body.clockStart);
      override = body.clockStart;
    }
    await route.fulfill({
      json: {
        override,
        byEmployee: { e1: "2026-11-24", e2: "2026-12-13" },
        employees: [{ id: "e1", name: "דנה" }, { id: "e2", name: "ראדיה" }, { id: "e3", name: "יוסי" }],
        canEdit: true,
      },
    });
  });
  const pending = (id: string, date: string) => ({
    id, businessId: "harness", employeeId: "e1", userId: "u", date, startTime: "08:00", endTime: "12:00", workplace: "HOME",
    reason: "עבודה לפני הפעלת השעון", status: "PENDING", reviewedByUserId: null, reviewedAt: null, reviewNote: "", sessionId: null,
    createdAt: "2026-12-15T08:00:00.000Z", updatedAt: null,
  });
  await page.route("**/api/attendance/requests**", async (route) => {
    await route.fulfill({ json: { requests: [pending("r1", "2026-12-08"), pending("r2", "2026-12-16")], pendingCount: 2, countedFromTasks: ["r1"] } });
  });
}

test.describe("work days by the tasks", () => {
  test.beforeEach(async ({ page }) => {
    page.on("console", (message) => {
      if (message.type() === "error") console.log(`[browser error] ${message.text().slice(0, 400)}`);
    });
  });

  test("cards, day tags, setting, request note", async ({ page }, info) => {
    const saved: unknown[] = [];
    await mockApi(page, saved);
    await page.goto("/dev/workdays-harness");
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });

    // 2 shifts + 2 days by the tasks (08/12: 08:00–13:00 joined = 5h; 09/12: 3h).
    const days = page.getByTestId("summary-work-days");
    await expect(days.locator("p").nth(2)).toHaveText("4");
    await expect(page.getByTestId("summary-work-days-from-tasks")).toHaveText("מתוכם 2 לפי המשימות");
    await expect(page.getByTestId("harness-day-rows").getByTestId("from-tasks-tag")).toHaveCount(2);
    await expect(page.getByTestId("harness-day-rows")).toContainText("5:00");
    await expect(page.getByTestId("attendance-no-clockin-days")).toContainText(": 0");
    await expect(page.getByTestId("clock-start-note")).toHaveText("שעון הנוכחות פעיל אצלך מ-15/12/2026");

    // Request for a day already counted: the note; the later one: none.
    await expect(page.getByTestId("request-counted-from-tasks")).toHaveCount(1);
    await expect(page.getByTestId("request-counted-from-tasks")).toHaveText("היום כבר נספר לפי המשימות");

    // Setting: per-employee default, table of actual starts, override for everyone.
    const settings = page.getByTestId("clock-start-settings");
    await expect(settings).toContainText("לפני התאריך הזה ימי העבודה נספרים לפי המשימות והיומן");
    await expect(settings).toContainText("ברירת מחדל: לכל עובד לפי המשמרת הראשונה שלו");
    const table = page.getByTestId("clock-start-table");
    await expect(table.getByRole("row", { name: /דנה/ })).toContainText("24/11/2026");
    await expect(table.getByRole("row", { name: /ראדיה/ })).toContainText("13/12/2026");
    await expect(table.getByRole("row", { name: /יוסי/ })).toContainText("אין משמרות");
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/workdays-${info.project.name}-light.png`, fullPage: true });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/workdays-${info.project.name}-dark.png`, fullPage: true });
  });

  test("override applies to everyone; back to default removes it", async ({ page }) => {
    const saved: unknown[] = [];
    await mockApi(page, saved);
    await page.goto("/dev/workdays-harness");
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    const settings = page.getByTestId("clock-start-settings");
    await expect(settings).toBeVisible();
    await page.getByTestId("clock-start-field").click();
    await page.locator("[data-date=\"2026-12-14\"]").click();
    await settings.getByRole("button", { name: "שמירה" }).click();
    await expect(page.getByTestId("clock-start-override")).toContainText("14/12/2026");
    expect(saved).toEqual(["2026-12-14"]);
    const table = page.getByTestId("clock-start-table");
    await expect(table.getByText("מהעקיפה")).toHaveCount(3);
    await settings.getByRole("button", { name: "חזרה לברירת המחדל" }).click();
    await expect(page.getByTestId("clock-start-override")).toHaveCount(0);
    await expect(table.getByText("מהעקיפה")).toHaveCount(0);
    expect(saved.at(-1)).toBeNull();
  });

  test("an employee does not see the setting", async ({ page }) => {
    await mockApi(page, [], false);
    await page.goto("/dev/workdays-harness");
    await expect(page.getByTestId("summary-work-days")).toBeVisible();
    await expect(page.getByTestId("clock-start-settings")).toHaveCount(0);
  });

  test("Arabic", async ({ page }, info) => {
    await mockApi(page, []);
    await page.goto("/dev/workdays-harness");
    await page.evaluate(() => window.localStorage.setItem("wego.language", "ar"));
    await page.reload();
    await expect(page.getByTestId("summary-work-days-from-tasks")).toHaveText("منها 2 حسب المهام");
    await expect(page.getByTestId("request-counted-from-tasks")).toHaveText("هذا اليوم محسوب مسبقًا حسب المهام");
    await expect(page.getByTestId("clock-start-note")).toHaveText("ساعة الحضور مفعّلة لديك منذ 15/12/2026");
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/workdays-${info.project.name}-ar.png`, fullPage: true });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/workdays-${info.project.name}-ar-dark.png`, fullPage: true });
  });
});
