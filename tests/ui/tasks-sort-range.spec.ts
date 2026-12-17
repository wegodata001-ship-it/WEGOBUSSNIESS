import { expect, test, type Page } from "@playwright/test";

/** Tasks page: sort by date (new → old by default) and the "מתאריך" / "עד תאריך" filter — desktop and 390px. */

const DESC = ["dec-24", "weekly", "dec-17-early", "dec-17-late", "dec-01", "nov-20", "no-date"];
const ASC = ["nov-20", "dec-01", "dec-17-early", "dec-17-late", "weekly", "dec-24", "no-date"];

async function noPageOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768;

/** Row ids in the order shown (table on desktop, cards on phones). */
async function shown(page: Page) {
  const list = page.getByTestId(isPhone(page) ? "harness-cards" : "harness-table");
  return list.locator("[data-row]").evaluateAll((items) => items.map((item) => item.getAttribute("data-row")));
}

async function openFilters(page: Page) {
  if (!isPhone(page)) return;
  const toggle = page.getByTestId("tasks-filters").locator("button[aria-expanded]").first();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}

async function pickDate(page: Page, field: "from" | "to", date: string) {
  await page.getByTestId(`tasks-range-${field}`).click();
  const dialog = page.getByRole("dialog");
  // Move the calendar to the date's month when needed (it opens on the current value or today).
  for (let index = 0; index < 3 && !(await dialog.locator(`[data-date="${date}"]`).count()); index += 1) {
    await dialog.getByRole("button", { name: "חודש קודם" }).click();
  }
  await dialog.locator(`[data-date="${date}"]`).click();
}

test.describe("tasks: sort by date + date range", () => {
  test.beforeEach(async ({ page }) => {
    page.on("console", (message) => {
      if (message.type() === "error") console.log(`[browser error] ${message.text().slice(0, 400)}`);
    });
    await page.goto("/dev/tasks-sort-harness");
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await expect(page.getByTestId("tasks-sort-harness")).toBeVisible();
  });

  test("sort: new → old by default, click toggles, arrow shows the way, no date last", async ({ page }, info) => {
    expect(await shown(page)).toEqual(DESC);
    const sort = page.getByTestId(isPhone(page) ? "tasks-sort-mobile" : "tasks-sort-date");
    await expect(sort).toHaveAttribute("data-dir", "desc");
    await expect(sort.locator("svg")).toHaveClass(/arrow-down/);
    await sort.click();
    await expect(sort).toHaveAttribute("data-dir", "asc");
    await expect(sort.locator("svg")).toHaveClass(/arrow-up/);
    expect(await shown(page)).toEqual(ASC);
    if (!isPhone(page)) await expect(page.locator("th[aria-sort]")).toHaveAttribute("aria-sort", "ascending");
    await sort.click();
    expect(await shown(page)).toEqual(DESC);
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/tasks-sort-${info.project.name}.png`, fullPage: true });
  });

  test("range: from only, to only, invalid, clear", async ({ page }) => {
    await openFilters(page);
    await expect(page.getByTestId("tasks-range-from")).toBeVisible();
    await expect(page.getByTestId("tasks-range-to")).toBeVisible();

    // Only "from" → that day onward (the weekly task comes up on 20/12).
    await pickDate(page, "from", "2026-12-17");
    expect(await shown(page)).toEqual(["dec-24", "weekly", "dec-17-early", "dec-17-late"]);

    // Both → inclusive.
    await pickDate(page, "to", "2026-12-17");
    expect(await shown(page)).toEqual(["dec-17-early", "dec-17-late"]);

    // Only "to" → up to and including that day.
    await page.getByTestId("tasks-range-clear").click();
    expect(await shown(page)).toEqual(DESC);
    await pickDate(page, "to", "2026-12-01");
    expect(await shown(page)).toEqual(["dec-01", "nov-20"]);

    // "to" before "from" → a short note, nothing filtered.
    await pickDate(page, "from", "2026-12-20");
    await expect(page.getByTestId("tasks-range-invalid")).toBeVisible();
    await expect(page.getByTestId("tasks-range-invalid")).toHaveText("\"עד תאריך\" מוקדם מ\"מתאריך\" – התאריכים לא סוננו");
    expect(await shown(page)).toEqual(DESC);

    await page.getByTestId("tasks-range-clear").click();
    await expect(page.getByTestId("tasks-range-invalid")).toHaveCount(0);
    await expect(page.getByTestId("tasks-range-clear")).toHaveCount(0);
    expect(await shown(page)).toEqual(DESC);
    await noPageOverflow(page);
  });

  test("quick ranges, with the search and the sort", async ({ page }, info) => {
    await openFilters(page);
    await page.getByTestId("tasks-range-preset-week").click();
    await expect(page.getByTestId("tasks-range-preset-week")).toHaveAttribute("aria-pressed", "true");
    // Sun 13/12 – Sat 19/12: the weekly task (Sunday 13/12) and today's two.
    expect(await shown(page)).toEqual(["weekly", "dec-17-early", "dec-17-late"]);
    await page.getByTestId("tasks-range-preset-today").click();
    expect(await shown(page)).toEqual(["dec-17-early", "dec-17-late"]);
    await page.getByTestId("tasks-range-preset-prevMonth").click();
    expect(await shown(page)).toEqual(["nov-20"]);
    await page.getByTestId("tasks-range-preset-month").click();
    expect(await shown(page)).toEqual(["dec-24", "weekly", "dec-17-early", "dec-17-late", "dec-01"]);
    // Works together with other filters.
    await page.getByTestId("tasks-filters").getByPlaceholder("חיפוש").fill("דוח");
    expect(await shown(page)).toEqual(["dec-24"]);
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/tasks-range-${info.project.name}-light.png`, fullPage: true });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/tasks-range-${info.project.name}-dark.png`, fullPage: true });
  });

  test("Arabic", async ({ page }, info) => {
    // Before any script runs, so the page's first mount does not write "he" back over it.
    await page.addInitScript(() => window.localStorage.setItem("wego.language", "ar"));
    await page.reload();
    await openFilters(page);
    await expect(page.getByTestId("tasks-range-preset-prevMonth")).toHaveText("الشهر السابق");
    await expect(page.getByTestId("tasks-filters")).toContainText("من تاريخ");
    await expect(page.getByTestId("tasks-filters")).toContainText("إلى تاريخ");
    await page.getByTestId("tasks-range-preset-today").click();
    await expect(page.getByTestId("tasks-range-clear")).toHaveText("مسح التواريخ");
    await noPageOverflow(page);
    await page.screenshot({ path: `test-results/tasks-range-${info.project.name}-ar.png`, fullPage: true });
  });
});
