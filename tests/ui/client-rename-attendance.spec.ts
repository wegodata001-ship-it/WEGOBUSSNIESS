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
    await expect(page.getByTestId("attendance-log-only-days")).toContainText(": 0");

    await expect(async () => {
      await page.getByRole("button", { name: "החודש הקודם" }).click();
      await expect(days).toContainText("01/11–30/11/2026", { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await expect(days.locator("p").nth(2)).toHaveText("3");
    await expect(page.getByTestId("attendance-log-only-days")).toContainText(": 1");
    await expect(page.getByTestId("attendance-log-only-days").getByRole("link")).toHaveAttribute("href", /from=2026-11-01&to=2026-11-30/);
    expect(await days.locator("bdi").evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");

    await page.getByTestId("harness-toggle-team").click();
    await expect(page.getByTestId("attendance-range-summary")).toContainText("כל העובדים");
    await expect(days.locator("p").nth(2)).toHaveText("4");
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/attendance-range-${info.project.name}-light.png`, fullPage: true });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/attendance-range-${info.project.name}-dark.png`, fullPage: true });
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
