import { expect, test, type Page } from "@playwright/test";

/** Rename-everywhere window and attendance range cards — Hebrew, Arabic, dark mode, no page overflow. */

async function noPageOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
}

const COUNTS = { tasks: 4, projects: 1, workLogs: 7, documents: 2, movements: 3 };

/** Answers the work-catalog API in the browser: nothing reaches a server or Firebase. */
async function mockCatalog(page: Page, calls: string[]) {
  await page.route("**/api/business/work-catalog", async (route) => {
    const body = route.request().postDataJSON() as { action: string; data: { name: string } };
    calls.push(body.action);
    if (body.data.name === "בטא") {
      await route.fulfill({ status: 409, json: { error: "DUPLICATE_NAME" } });
      return;
    }
    await route.fulfill({ json: { ok: true, id: "c1", name: body.data.name, oldName: "אקמה", newName: body.data.name, counts: COUNTS, total: 17 } });
  });
}

/** The Next.js dev badge sits over the window's buttons on a phone; it is not part of the app. */
async function hideDevOverlay(page: Page) {
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
}

test.describe("client rename + attendance range", () => {
  test.beforeEach(async ({ page }) => {
    page.on("console", (message) => {
      if (message.type() === "error") console.log(`[browser error] ${message.text().slice(0, 400)}`);
    });
  });

  test("rename window: preview, duplicate, confirm", async ({ page }, info) => {
    const calls: string[] = [];
    await mockCatalog(page, calls);
    await page.goto("/dev/client-rename-harness");
    await expect(page.getByTestId("client-rename-harness")).toBeVisible();
    await hideDevOverlay(page);

    const dialog = page.getByTestId("client-rename-dialog");
    await expect(async () => {
      await page.getByTestId("harness-open-rename").click();
      await expect(dialog).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });

    const input = page.getByTestId("client-rename-input");
    await input.fill("בטא");
    await expect(dialog).toContainText("כבר יש לקוח בשם הזה");
    await expect(page.getByRole("button", { name: "עדכון" })).toBeDisabled();

    await input.fill("אקמה בע\"מ");
    const preview = page.getByTestId("client-rename-preview");
    await expect(preview).toContainText("סה״כ 17 רשומות");
    await expect(preview).toContainText("דיווחים ביומן העבודה");
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/client-rename-${info.project.name}-light.png`, fullPage: true });

    await page.getByRole("button", { name: "עדכון" }).click();
    await expect(page.getByTestId("client-rename-confirm")).toContainText("17");
    expect(calls).not.toContain("renameClientEverywhere");
    await page.getByRole("button", { name: "כן, לעדכן" }).click();
    await expect(dialog).toContainText("עודכנו 17 רשומות");
    expect(calls).toContain("renameClientEverywhere");
    await expect(page.getByTestId("harness-client-name")).toHaveText("אקמה בע\"מ");

    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/client-rename-${info.project.name}-dark.png`, fullPage: true });
  });

  test("attendance cards follow the range", async ({ page }, info) => {
    await page.goto("/dev/client-rename-harness");
    const days = page.getByTestId("summary-work-days");
    // This month (1–16/12): one shift.
    await expect(days).toContainText("01/12–16/12/2026");
    await expect(days).toContainText("1");
    await expect(page.getByTestId("attendance-no-clockin-days")).toContainText(": 0");

    await expect(async () => {
      await page.getByRole("button", { name: "החודש הקודם" }).click();
      await expect(days).toContainText("01/11–30/11/2026", { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await expect(days.locator("p").nth(2)).toHaveText("3");
    await expect(page.getByTestId("attendance-no-clockin-days")).toContainText(": 1");
    await expect(page.getByTestId("attendance-no-clockin-days").getByRole("link")).toHaveAttribute("href", /from=2026-11-01&to=2026-11-30/);
    expect(await days.locator("bdi").evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");

    await page.getByTestId("harness-toggle-team").click();
    await expect(page.getByTestId("attendance-range-summary")).toContainText("כל העובדים");
    await expect(days.locator("p").nth(2)).toHaveText("4");
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/attendance-range-${info.project.name}-light.png`, fullPage: true });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/attendance-range-${info.project.name}-dark.png`, fullPage: true });
  });

  test("complete attendance from tasks: suggested hours, edit, one reason, a request per day", async ({ page }, info) => {
    const sentBodies: Array<{ days: Array<{ date: string; startTime: string; endTime: string; workplace: string }>; reason: string }> = [];
    await page.route("**/api/attendance/requests", async (route) => {
      const body = route.request().postDataJSON() as { action: string; days: Array<{ date: string; startTime: string; endTime: string; workplace: string }>; reason: string };
      sentBodies.push(body);
      await route.fulfill({
        json: {
          ok: true,
          results: body.days.map((day, index) => (index === 0
            ? { date: day.date, ok: true, request: { id: `r${index}`, ...day, status: "PENDING", reason: body.reason } }
            : { date: day.date, ok: false, error: "OVERLAP" })),
        },
      });
    });
    await page.goto("/dev/client-rename-harness");
    await hideDevOverlay(page);
    const modal = page.getByTestId("bulk-completion");
    await expect(async () => {
      await page.getByTestId("harness-open-bulk").click();
      await expect(modal).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });

    const days = page.getByTestId("bulk-day");
    await expect(days).toHaveCount(2);
    // In = earliest start, out = latest end (tasks + log rows); place "from home".
    await expect(days.nth(0).getByTestId("bulk-start")).toHaveValue("07:30");
    await expect(days.nth(0).getByTestId("bulk-end")).toHaveValue("13:15");
    await expect(days.nth(1).getByTestId("bulk-start")).toHaveValue("08:00");
    await expect(days.nth(1).getByTestId("bulk-end")).toHaveValue("16:30");
    await expect(days.nth(0).getByTestId("bulk-place")).toHaveValue("HOME");
    await expect(days.nth(0)).toContainText("פגישת לקוח");
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/bulk-completion-${info.project.name}-light.png`, fullPage: true });

    // Reason is required.
    await page.getByRole("button", { name: /שליחה/ }).click();
    await expect(modal.getByRole("alert")).toBeVisible();
    expect(sentBodies).toHaveLength(0);

    await days.nth(0).getByTestId("bulk-start").fill("07:00");
    await page.getByTestId("bulk-reason").fill("עבודה לפני הפעלת השעון");
    await page.getByRole("button", { name: "שליחה (2 ימים)" }).click();
    await expect(days.nth(0)).toContainText("נשלחה בקשה");
    await expect(days.nth(1).getByRole("alert")).toBeVisible();
    expect(sentBodies[0]!.days).toEqual([
      { date: "2026-12-08", startTime: "07:00", endTime: "13:15", workplace: "HOME" },
      { date: "2026-12-09", startTime: "08:00", endTime: "16:30", workplace: "HOME" },
    ]);
    expect(sentBodies[0]!.reason).toBe("עבודה לפני הפעלת השעון");
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/bulk-completion-${info.project.name}-dark.png`, fullPage: true });
  });

  test("manager: approve selected", async ({ page }, info) => {
    const pending = (id: string, employeeId: string, date: string) => ({
      id, businessId: "harness", employeeId, userId: "u", date, startTime: "08:00", endTime: "12:00", workplace: "HOME",
      reason: "עבודה לפני הפעלת השעון", status: "PENDING", reviewedByUserId: null, reviewedAt: null, reviewNote: "", sessionId: null,
      createdAt: "2026-12-15T08:00:00.000Z", updatedAt: null,
    });
    const list = [pending("r1", "e1", "2026-12-08"), pending("r2", "e1", "2026-12-09"), pending("r3", "e2", "2026-12-09")];
    const approved: string[][] = [];
    await page.route("**/api/attendance/requests**", async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({ json: { requests: list, pendingCount: list.length } });
        return;
      }
      const body = route.request().postDataJSON() as { action: string; requestIds: string[] };
      expect(body.action).toBe("approveMany");
      approved.push(body.requestIds);
      await route.fulfill({
        json: {
          ok: true,
          results: body.requestIds.map((requestId) => (requestId === "r2"
            ? { requestId, ok: false, error: "OVERLAP" }
            : { requestId, ok: true, request: { ...list.find((item) => item.id === requestId), status: "APPROVED" } })),
        },
      });
    });
    await page.goto("/dev/client-rename-harness");
    await hideDevOverlay(page);
    await expect(async () => {
      await page.getByTestId("harness-open-panel").click();
      await expect(page.getByTestId("attendance-requests-bulk")).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });

    const approve = page.getByRole("button", { name: /אישור מסומנים/ });
    await expect(approve).toBeDisabled();
    await page.getByTestId("attendance-request-select").nth(0).check();
    await page.getByTestId("attendance-request-select").nth(1).check();
    await expect(approve).toHaveText(/\(2\)/);
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/requests-bulk-${info.project.name}-light.png`, fullPage: true });
    await approve.click();
    await expect(page.getByTestId("attendance-requests-bulk")).toContainText("אושרו 1 בקשות");
    expect(approved).toEqual([["r1", "r2"]]);
    // r1 approved (no checkbox any more); r2 failed and stays ticked with its reason.
    await expect(page.getByTestId("attendance-request-select")).toHaveCount(2);
    await expect(page.getByRole("alert").first()).toBeVisible();
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/requests-bulk-${info.project.name}-dark.png`, fullPage: true });
  });

  test("Arabic", async ({ page }, info) => {
    await page.goto("/dev/client-rename-harness");
    await page.evaluate(() => window.localStorage.setItem("wego.language", "ar"));
    await page.reload();
    await expect(page.getByRole("button", { name: "الشهر السابق" })).toBeVisible();
    await expect(page.getByTestId("attendance-range-summary")).toContainText("ملخص للفترة المختارة");
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/attendance-range-${info.project.name}-ar.png`, fullPage: true });
  });
});
