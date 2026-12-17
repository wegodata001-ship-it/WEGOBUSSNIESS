import { expect, test, type Page } from "@playwright/test";

/**
 * Leads follow-up: next step in the lead window and the call log, "done → what's next?",
 * agenda (day / week / month), daily summary, funnel and lists — Hebrew, Arabic, dark, 390px.
 * Every /api/business/leads/* call is answered here; nothing reaches a server or Firebase.
 */

const MIN = 60_000;
const now = Date.now();
const iso = (offset: number) => new Date(now + offset).toISOString();

type Sent = { method: string; path: string; body: Record<string, unknown> | null };

function baseLists() {
  const builtin = (ids: string[], kinds = false) => ids.map((id) => ({ id, label: "", active: true, builtin: true, ...(kinds ? { kind: id } : {}) }));
  return {
    categories: [{ id: "c-vip", label: "VIP", active: true, builtin: false }],
    industries: builtin(["FRAME_CONTRACTOR", "EARTHWORKS", "RENOVATIONS", "SURVEYING", "RESTAURANT", "OTHER"]),
    actionTypes: builtin(["CALL", "MEETING_OFFICE", "MEETING_SITE", "MEETING_ZOOM", "WHATSAPP", "QUOTE", "OTHER"], true),
    lostReasons: builtin(["PRICE", "NO_ANSWER", "NOT_FIT", "COMPETITOR", "OTHER"]),
  };
}

const ACTIONS = [
  { id: "a-missed", leadId: "L1", typeId: "CALL", kind: "CALL", at: iso(-3 * 60 * MIN), durationMinutes: 0, assigneeEmployeeId: "e1", location: "", note: "לחזור אליו", status: "PLANNED", meetingId: null },
  { id: "a-call", leadId: "L1", typeId: "CALL", kind: "CALL", at: iso(5 * MIN), durationMinutes: 0, assigneeEmployeeId: "e1", location: "", note: "", status: "PLANNED", meetingId: null },
  { id: "a-meet", leadId: "L1", typeId: "MEETING_SITE", kind: "MEETING_SITE", at: iso(26 * 60 * MIN), durationMinutes: 60, assigneeEmployeeId: "e1", location: "הרצל 5, חיפה", note: "", status: "PLANNED", meetingId: "m1" },
  { id: "a-done", leadId: "L2", typeId: "WHATSAPP", kind: "WHATSAPP", at: iso(-60 * MIN), durationMinutes: 0, assigneeEmployeeId: "e2", location: "", note: "", status: "DONE", meetingId: null },
];

const LEAD_L1 = {
  id: "L1", name: "משה כהן – קבלן שלד בצפון", phone: "0501234567", status: "FOLLOW_UP", source: "PHONE",
  assignedEmployeeId: "e1", categoryId: "c-vip", industryId: "FRAME_CONTRACTOR", nextFollowUpAt: ACTIONS[0]!.at,
  nextActionId: "a-missed", nextActionTypeId: "CALL", callCount: 1, unreachedCount: 0, createdAt: iso(-86_400_000),
};

const ACTIVITY = [
  { id: "h1", type: "ACTION_PLANNED", actionId: "a-meet", actionTypeId: "MEETING_SITE", actionAt: ACTIONS[2]!.at, note: "", byName: "דנה", createdAt: iso(-30 * MIN) },
  { id: "h2", type: "CALL", outcome: "ANSWERED", status: "FOLLOW_UP", note: "מעוניין בהצעה", byName: "דנה", createdAt: iso(-40 * MIN) },
  { id: "h3", type: "STATUS", status: "FOLLOW_UP", note: "", byName: "דנה", createdAt: iso(-41 * MIN) },
];

const SUMMARY = {
  newLeads: 3, calls: 5,
  callsByOutcome: { ANSWERED: 2, NO_ANSWER: 2, BUSY: 1, VOICEMAIL: 0, WRONG_NUMBER: 0 },
  meetingsScheduled: 1, meetingsHeld: 1, actionsDone: 2, statusChanges: 2,
  statusChangesTo: { NEW: 0, NO_ANSWER: 0, FOLLOW_UP: 1, INTERESTED: 0, MEETING: 1, WON: 0, LOST: 0 },
  won: 1, lost: 0,
  leads: [{ leadId: "L1", name: "משה כהן", phone: "0501234567", status: "MEETING", entries: ACTIVITY }],
};

const ANALYTICS = {
  total: 10,
  funnel: [
    { stage: "NEW", count: 10, percent: 100 }, { stage: "IN_PROGRESS", count: 8, percent: 80 },
    { stage: "MEETING", count: 4, percent: 40 }, { stage: "WON", count: 2, percent: 20 }, { stage: "LOST", count: 3, percent: 30 },
  ],
  bySource: [{ key: "META", leads: 6, won: 1, lost: 2, winRate: 16.7, avgFirstCallHours: 1.5, avgCloseHours: 120 }],
  byCategory: [{ key: "c-vip", leads: 4, won: 2, lost: 0, winRate: 50, avgFirstCallHours: 0.5, avgCloseHours: 72 }, { key: "", leads: 6, won: 0, lost: 3, winRate: 0, avgFirstCallHours: null, avgCloseHours: null }],
  byIndustry: [{ key: "RENOVATIONS", leads: 3, won: 1, lost: 1, winRate: 33.3, avgFirstCallHours: 2, avgCloseHours: 48 }],
  byAssignee: [{ key: "e1", leads: 7, won: 2, lost: 1, winRate: 28.6, avgFirstCallHours: 1, avgCloseHours: 96 }],
  avgFirstCallHours: 1.5, avgCloseHours: 100,
  stuck: [{ leadId: "L2", name: "ליד בלי צעד", reason: "NO_NEXT_STEP", idleDays: 2, assignedEmployeeId: "e2" }, { leadId: "L3", name: "ליד ישן", reason: "IDLE", idleDays: 12, assignedEmployeeId: null }],
  kpis: { newLeads: 10, won: 2, conversionRate: 20, avgFirstCallHours: 1.5, avgCloseHours: 100, meetingsHeld: 3 },
  previous: { newLeads: 8, won: 2, conversionRate: 25, avgFirstCallHours: 3, avgCloseHours: 100, meetingsHeld: 0 },
  transitions: [{ from: "NEW", to: "IN_PROGRESS", percent: 80 }, { from: "IN_PROGRESS", to: "MEETING", percent: 50 }, { from: "MEETING", to: "WON", percent: 50 }],
  trend: [{ bucket: "2026-11-29", leads: 3, won: 0 }, { bucket: "2026-12-06", leads: 4, won: 1 }, { bucket: "2026-12-13", leads: 3, won: 1 }],
  trendUnit: "week",
  byLostReason: [{ key: "PRICE", leads: 2, won: 0, lost: 2, winRate: 0, avgFirstCallHours: null, avgCloseHours: null }],
  pipeline: [{ status: "INTERESTED", count: 2, value: 12000 }, { status: "MEETING", count: 1, value: 5000 }],
  openValue: 17000,
};

const SIMILAR = [{ id: "C1", name: "משה כהן בע\"מ", phone: "0501234567", taxId: "", email: "", reasons: ["PHONE"] }];

async function mockApi(page: Page, sent: Sent[]) {
  const lists = baseLists();
  await page.route("**/api/business/leads/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/business/leads", "");
    const method = request.method();
    let body: Record<string, unknown> | null = null;
    if (method !== "GET") {
      try { body = request.postDataJSON() as Record<string, unknown>; } catch { body = { raw: request.postData() ?? "" }; }
    }
    sent.push({ method, path, body });

    if (path === "/lists" && method === "GET") return route.fulfill({ json: { data: lists, canEdit: true } });
    if (path === "/lists" && method === "POST") {
      const list = String(body!.list) as keyof typeof lists;
      if (body!.op === "delete") return route.fulfill({ status: 409, json: { error: "IN_USE" } });
      if (body!.op === "add") {
        if (lists[list].some((item) => (item.label || item.id).toLowerCase() === String(body!.label).toLowerCase())) {
          return route.fulfill({ status: 409, json: { error: "DUPLICATE" } });
        }
        const id = `new-${lists[list].length}`;
        (lists[list] as Array<Record<string, unknown>>).push({ id, label: body!.label, active: true, builtin: false, ...(list === "actionTypes" ? { kind: body!.kind ?? "OTHER" } : {}) });
        return route.fulfill({ json: { ok: true, id, data: lists } });
      }
      return route.fulfill({ json: { ok: true, id: String(body!.id), data: lists } });
    }
    if (path === "/agenda") {
      return route.fulfill({ json: { data: ACTIONS, viewAll: true, leads: [{ id: "L1", name: LEAD_L1.name, phone: LEAD_L1.phone, status: "FOLLOW_UP", assignedEmployeeId: "e1" }, { id: "L2", name: "ליד בלי צעד", phone: "0521111111", status: "INTERESTED", assignedEmployeeId: "e2" }] } });
    }
    if (path === "/report") {
      return route.fulfill({ json: { data: { timezone: "Asia/Jerusalem", from: iso(0), to: iso(0), truncated: false, summary: SUMMARY, analytics: ANALYTICS, actions: [] } } });
    }
    if (path === "/similar-clients") return route.fulfill({ json: { data: SIMILAR } });
    if (path.endsWith("/convert") && method === "POST") {
      return route.fulfill({ json: { ok: true, clientId: "C1", clientName: SIMILAR[0]!.name, projectId: null, taskIds: [], taskErrors: [], documentId: null, needsManagerReview: false } });
    }
    if (/^\/L\d$/.test(path) && method === "GET") {
      return route.fulfill({ json: { data: { lead: LEAD_L1, activity: ACTIVITY, actions: ACTIONS.filter((item) => item.leadId === "L1") } } });
    }
    if (path.endsWith("/calls")) return route.fulfill({ json: { ok: true, status: "MEETING", nextFollowUpAt: iso(60 * MIN), nextError: null } });
    if (path.endsWith("/actions") && method === "POST") return route.fulfill({ json: { ok: true, id: "new-action", meetingId: null } });
    if (path.includes("/actions/")) return route.fulfill({ json: { ok: true, id: path.split("/").pop(), nextId: body?.next ? "next-1" : null } });
    return route.fulfill({ json: { ok: true, id: "x" } });
  });
}

async function noPageOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
}

async function hideDevOverlay(page: Page) {
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
}

async function open(page: Page, sent: Sent[]) {
  await mockApi(page, sent);
  await page.goto("/dev/leads-harness");
  await expect(page.getByTestId("leads-harness")).toBeVisible();
  await hideDevOverlay(page);
}

const lastSent = (sent: Sent[], method: string, test: (path: string) => boolean) => [...sent].reverse().find((item) => item.method === method && test(item.path));

test.describe("leads follow-up", () => {
  test.beforeEach(async ({ page }) => {
    page.on("console", (message) => {
      if (message.type() === "error") console.log(`[browser error] ${message.text().slice(0, 300)}`);
    });
  });

  test("list: category / industry tags and \"no next step\"", async ({ page }, info) => {
    const sent: Sent[] = [];
    await open(page, sent);
    const rows = page.locator("li").filter({ has: page.locator("button") });
    await expect(page.getByTestId("lead-category-tag").first()).toHaveText("VIP");
    await expect(page.getByTestId("lead-industry-tag").first()).toHaveText("קבלן שלד");
    await expect(page.getByTestId("lead-no-next-step-tag")).toHaveCount(1);
    await expect(rows.filter({ hasText: "ליד בלי צעד" }).getByTestId("lead-no-next-step-tag")).toBeVisible();
    await noPageOverflow(page);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/leads-list-${info.project.name}-dark.png`, fullPage: true });
  });

  test("lead window: plan a step of each kind, done asks what's next, new category", async ({ page }, info) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.getByText("משה כהן – קבלן שלד בצפון").click();
    const section = page.getByTestId("lead-next-step");
    await expect(section).toBeVisible();
    await expect(section.getByTestId("lead-action")).toHaveCount(3);
    await expect(section.locator('[data-testid="lead-action"][data-state="MISSED"]')).toHaveCount(1);
    await expect(section.locator('[data-kind="MEETING_SITE"]').getByTestId("nav-waze")).toHaveAttribute("href", /waze\.com\/ul\?q=/);
    // History shows planned steps, calls and status changes by time.
    await expect(page.locator('[data-testid="lead-history-item"][data-type="ACTION_PLANNED"]')).toContainText("פגישה אצל הלקוח");
    await expect(page.locator('[data-testid="lead-history-item"][data-type="CALL"]')).toContainText("ענה");

    // Plan: every type can be chosen; a meeting at the client asks for an address (+ Waze / Maps).
    for (const [typeId, isMeeting] of [["CALL", false], ["WHATSAPP", false], ["QUOTE", false], ["OTHER", false], ["MEETING_OFFICE", true], ["MEETING_ZOOM", true], ["MEETING_SITE", true]] as const) {
      await page.getByTestId("plan-next-step").click();
      const form = page.getByTestId("action-form-modal");
      await expect(form).toBeVisible();
      await form.getByTestId("action-form-type").selectOption(typeId);
      await expect(form.getByTestId("action-form-duration")).toHaveCount(isMeeting ? 1 : 0);
      if (typeId === "MEETING_SITE") {
        await form.getByTestId("action-form-location").fill("הנביאים 10, ירושלים");
        await expect(form.getByTestId("nav-maps")).toHaveAttribute("href", /google\.com\/maps/);
        await form.getByTestId("action-form-duration").selectOption("90");
      }
      if (typeId === "MEETING_ZOOM") await form.getByTestId("action-form-location").fill("https://zoom.us/j/123");
      if (info.project.name === "android-390" && typeId === "MEETING_SITE") {
        await noPageOverflow(page);
        await page.evaluate(() => document.documentElement.classList.add("dark"));
        await page.screenshot({ path: `test-results/leads-plan-step-${info.project.name}-dark.png` });
        await page.evaluate(() => document.documentElement.classList.remove("dark"));
      }
      await form.getByRole("button", { name: "שמירה", exact: true }).click();
      await expect(form).toHaveCount(0);
      const post = lastSent(sent, "POST", (path) => path === "/L1/actions")!;
      expect(post.body!.typeId).toBe(typeId);
      expect(typeof post.body!.at).toBe("string");
      expect(post.body!.assigneeEmployeeId).toBe("e1");
      if (typeId === "MEETING_SITE") {
        expect(post.body!.location).toBe("הנביאים 10, ירושלים");
        expect(post.body!.durationMinutes).toBe(90);
      }
    }

    // Done → "what's next?": no follow-up, then with a next step.
    await section.locator('[data-testid="lead-action"][data-state="MISSED"]').getByTestId("action-done").click();
    const done = page.getByTestId("action-done-modal");
    await expect(done).toContainText("מה הצעד הבא?");
    await done.getByTestId("done-no-next").click();
    expect(lastSent(sent, "PATCH", (path) => path === "/L1/actions/a-missed")!.body).toMatchObject({ op: "done", next: null });

    await section.locator('[data-testid="lead-action"]').filter({ hasNot: page.locator('[data-state="MISSED"]') }).first().getByTestId("action-done").click();
    await page.getByTestId("action-done-modal").locator("textarea").first().fill("דיברנו, שולח הצעה");
    await page.getByTestId("done-next-type").selectOption("QUOTE");
    await page.getByRole("button", { name: "שמירה וקביעת הצעד" }).click();
    const withNext = lastSent(sent, "PATCH", (path) => path.startsWith("/L1/actions/"))!;
    expect(withNext.body).toMatchObject({ op: "done", note: "דיברנו, שולח הצעה", next: { typeId: "QUOTE" } });

    // Category: "+ new category" inside the list.
    await page.getByTestId("lead-category").selectOption("__add__");
    await page.getByTestId("lead-category-new").fill("לקוח חוזר");
    await page.getByTestId("lead-category-save").click();
    expect(lastSent(sent, "POST", (path) => path === "/lists")!.body).toMatchObject({ op: "add", list: "categories", label: "לקוח חוזר" });
    await expect(page.getByTestId("lead-category")).toHaveValue("new-1");
    await page.getByTestId("lead-industry").selectOption("__add__");
    await page.getByTestId("lead-industry-new").fill("VIP");
    await page.getByTestId("lead-industry-save").click();
    await expect(page.getByText("הערך כבר קיים ברשימה")).toHaveCount(0);
    await noPageOverflow(page);
  });

  test("call log: not reached = automatic callback, reached = choose the next step", async ({ page }) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.getByRole("button", { name: "תיעוד שיחה" }).first().click();
    await page.getByTestId("app-modal").getByRole("button", { name: "לא ענה", exact: true }).click();
    await expect(page.getByTestId("call-step-auto")).toBeVisible();
    await expect(page.getByTestId("call-next-step")).toContainText("חזרה אוטומטית");
    await page.getByTestId("app-modal").getByRole("button", { name: "ענה", exact: true }).click();
    await expect(page.getByTestId("call-step-auto")).toHaveCount(0);
    await expect(page.getByTestId("call-step")).toBeVisible();
    await page.getByTestId("app-modal").getByRole("button", { name: "נקבעה פגישה", exact: true }).click();
    await expect(page.getByTestId("call-step-type")).toHaveValue("MEETING_OFFICE");
    await page.getByRole("button", { name: "שמירת השיחה" }).click();
    const call = lastSent(sent, "POST", (path) => path === "/L1/calls")!;
    expect(call.body).toMatchObject({ outcome: "ANSWERED", nextStatus: "MEETING", nextStep: { typeId: "MEETING_OFFICE", durationMinutes: 60 } });

    await page.getByRole("button", { name: "תיעוד שיחה" }).first().click();
    await page.getByTestId("app-modal").getByRole("button", { name: "ענה", exact: true }).click();
    await page.getByTestId("call-step-none").click();
    await page.getByRole("button", { name: "שמירת השיחה" }).click();
    expect(lastSent(sent, "POST", (path) => path === "/L1/calls")!.body!.nextStep).toBeNull();
  });

  test("agenda: today, week and month", async ({ page }, info) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.getByTestId("harness-agenda").click();
    await expect(page.getByTestId("lead-agenda")).toBeVisible();
    await expect(page.getByTestId("agenda-count-missed")).toContainText("1");
    const list = page.getByTestId("agenda-list");
    await expect(list.getByTestId("lead-action").first()).toHaveAttribute("data-state", "MISSED");
    await expect(list.getByTestId("agenda-dial").first()).toHaveAttribute("href", "tel:0501234567");
    await expect(list.getByTestId("action-log-call").first()).toBeVisible();
    await noPageOverflow(page);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/leads-agenda-day-${info.project.name}-dark.png`, fullPage: true });
    await page.evaluate(() => document.documentElement.classList.remove("dark"));

    // Log a call from the agenda: it closes that planned call.
    await list.locator('[data-testid="lead-action"][data-state="PLANNED"]').getByTestId("action-log-call").click();
    await page.getByTestId("app-modal").getByRole("button", { name: "ענה", exact: true }).click();
    await page.getByTestId("call-step-none").click();
    await page.getByRole("button", { name: "שמירת השיחה" }).click();
    expect(lastSent(sent, "POST", (path) => path === "/L1/calls")!.body!.actionId).toBe("a-call");

    await page.getByTestId("agenda-view-week").click();
    await expect(page.getByTestId("agenda-board").getByTestId("agenda-day")).toHaveCount(7);
    // Each day shows its actions: "HH:MM · name", coloured by type, missed in red.
    const cellItems = page.getByTestId("agenda-board").getByTestId("agenda-cell-item");
    expect(await cellItems.count()).toBeGreaterThanOrEqual(1);
    await expect(cellItems.first()).toContainText(/\d{2}:\d{2}/);
    await expect(cellItems.first()).toContainText("משה כהן");
    const missedItem = page.locator('[data-testid="agenda-cell-item"][data-state="MISSED"]');
    if (await missedItem.count()) await expect(missedItem.first()).toHaveClass(/red/);
    await page.getByTestId("agenda-day").filter({ has: page.getByTestId("agenda-cell-item") }).first().getByTestId("agenda-day-open").click();
    await expect(page.getByTestId("agenda-list").getByTestId("lead-action").first()).toBeVisible();
    // Clicking an action opens its lead.
    await cellItems.first().click();
    await expect(page.getByTestId("lead-next-step")).toBeVisible();
    await page.getByRole("button", { name: /סגירה|סגור/ }).first().click();
    await noPageOverflow(page);

    await page.getByTestId("agenda-view-month").click();
    expect(await page.getByTestId("agenda-day").count()).toBeGreaterThanOrEqual(28);
    await page.getByTestId("agenda-filter-type").selectOption("MEETING_SITE");
    await expect(page.locator('[data-testid="agenda-cell-item"][data-kind="CALL"]')).toHaveCount(0);
    await noPageOverflow(page);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/leads-agenda-month-${info.project.name}-dark.png`, fullPage: true });
    const agendaCalls = sent.filter((item) => item.path === "/agenda");
    expect(agendaCalls.length).toBeGreaterThanOrEqual(3);
  });

  test("daily summary: numbers, per-lead list, copy and CSV", async ({ page }, info) => {
    const sent: Sent[] = [];
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => { (window as unknown as { copied: string }).copied = text; } }, configurable: true });
    });
    await open(page, sent);
    await page.getByTestId("harness-daily").click();
    await expect(page.getByTestId("daily-new")).toContainText("3");
    await expect(page.getByTestId("daily-calls")).toContainText("5");
    await expect(page.getByTestId("daily-meetings-scheduled")).toContainText("1");
    await expect(page.getByTestId("daily-outcomes")).toContainText("תפוס");
    await expect(page.getByTestId("daily-leads")).toContainText("משה כהן");
    await page.getByTestId("daily-copy").click();
    const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied);
    expect(copied).toContain("לידים חדשים: 3");
    expect(copied).toContain("שיחות שתועדו: 5");
    expect(copied).toContain("• משה כהן:");
    const download = page.waitForEvent("download");
    await page.getByTestId("daily-csv").click();
    expect((await download).suggestedFilename()).toMatch(/^leads-\d{4}-\d{2}-\d{2}\.csv$/);
    const report = lastSent(sent, "GET", (path) => path === "/report");
    expect(report).toBeTruthy();
    await noPageOverflow(page);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/leads-daily-${info.project.name}-dark.png`, fullPage: true });
  });

  test("analysis: funnel, breakdowns and stuck leads", async ({ page }, info) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.getByTestId("harness-analytics").click();
    const funnel = page.getByTestId("analytics-funnel");
    await expect(funnel.locator('[data-stage="MEETING"]')).toContainText("4");
    await expect(funnel.locator('[data-stage="MEETING"]')).toContainText("40%");
    await expect(page.getByTestId("analytics-category")).toContainText("VIP");
    await expect(page.getByTestId("analytics-category")).toContainText("ללא");
    await expect(page.getByTestId("analytics-industry")).toContainText("שיפוצים");
    await expect(page.getByTestId("analytics-stuck")).toContainText("אין צעד הבא");
    await expect(page.getByTestId("analytics-stuck")).toContainText("12");
    await page.getByTestId("analytics-range-prevMonth").click();
    await expect.poll(() => sent.filter((item) => item.path === "/report").length).toBeGreaterThanOrEqual(2);
    await noPageOverflow(page);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/leads-analytics-${info.project.name}-dark.png`, fullPage: true });
  });

  test("planning: today = plan + report, next week in short, CSV", async ({ page }, info) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.getByTestId("harness-daily").click();
    await expect(page.getByTestId("daily-mode")).toHaveAttribute("data-mode", "both");
    await expect(page.getByTestId("lead-plan-day")).toBeVisible();
    await expect(page.getByTestId("daily-new")).toContainText("3");
    await page.getByTestId("daily-scope-nextWeek").click();
    await expect(page.getByTestId("daily-mode")).toHaveAttribute("data-mode", "plan");
    await expect(page.getByTestId("lead-plan-week").getByTestId("plan-week-day")).toHaveCount(7);
    const download = page.waitForEvent("download");
    await page.getByTestId("plan-csv").click();
    expect((await download).suggestedFilename()).toMatch(/\.csv$/);
    expect(sent.some((item) => item.path === "/agenda")).toBe(true);
    await noPageOverflow(page);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/leads-plan-${info.project.name}-dark.png`, fullPage: true });
  });

  test("analysis: KPIs against the previous period, reason not converted, pipeline", async ({ page }) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.getByTestId("harness-analytics").click();
    await expect(page.getByTestId("kpi-new").getByTestId("kpi-value")).toHaveText("10");
    await expect(page.getByTestId("kpi-new").getByTestId("kpi-change")).toHaveAttribute("data-change", "25");
    await expect(page.getByTestId("kpi-first-call").getByTestId("kpi-change")).toHaveAttribute("data-change", "-50");
    await expect(page.getByTestId("analytics-lost-reason")).toContainText("מחיר");
    await expect(page.getByTestId("analytics-trend")).toBeVisible();
    await expect(page.getByTestId("analytics-pipeline")).toContainText("17,000");
    await page.getByTestId("analytics-employee").selectOption("e1");
    await expect.poll(() => sent.some((item) => item.path === "/report" && item.method === "GET")).toBe(true);
    await noPageOverflow(page);
  });

  test("convert to client: duplicate found → link to the existing client", async ({ page }, info) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.getByText("משה כהן – קבלן שלד בצפון").click();
    await page.getByTestId("lead-convert").click();
    const wizard = page.getByTestId("convert-wizard");
    await expect(wizard).toBeVisible();
    await expect(page.getByTestId("convert-name")).toHaveValue("משה כהן – קבלן שלד בצפון");
    await expect(page.getByTestId("convert-phone")).toHaveValue("0501234567");
    await expect(page.getByTestId("convert-similar")).toContainText("משה כהן בע\"מ");
    await page.getByTestId("convert-link-existing").first().click();
    await expect(page.getByTestId("convert-linked")).toBeVisible();
    await noPageOverflow(page);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/leads-convert-${info.project.name}-dark.png`, fullPage: true });
    await page.evaluate(() => document.documentElement.classList.remove("dark"));
    for (let guard = 0; guard < 6 && !(await page.getByTestId("convert-finish").isVisible()); guard += 1) {
      await page.getByTestId("convert-next").click();
    }
    await page.getByTestId("convert-finish").click();
    await expect(page.getByTestId("convert-done")).toBeVisible();
    const convert = lastSent(sent, "POST", (path) => path === "/L1/convert");
    expect(String(convert?.body?.raw ?? "")).toContain('"existingId":"C1"');
  });

  test("settings lists: add, in-use cannot be deleted", async ({ page }) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.getByTestId("harness-settings").click();
    await expect(page.getByTestId("lead-lists-settings")).toBeVisible();
    await page.getByTestId("lead-list-add-industries").fill("נגרות");
    await page.getByTestId("lead-list-industries").getByRole("button", { name: "הוספה" }).click();
    await expect(page.getByTestId("lead-list-industries")).toContainText("נגרות");
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByTestId("lead-list-categories").getByTestId("lead-list-delete").first().click();
    const confirm = page.getByRole("button", { name: /מחיקה|מחק/ }).last();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect(page.getByTestId("lead-lists-error")).toContainText("הערך בשימוש");
    await noPageOverflow(page);
  });

  test("Arabic", async ({ page }, info) => {
    const sent: Sent[] = [];
    await open(page, sent);
    await page.evaluate(() => window.localStorage.setItem("wego.language", "ar"));
    await page.reload();
    await hideDevOverlay(page);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("lead-no-next-step-tag")).toContainText("لا توجد خطوة تالية");
    await page.getByText("משה כהן – קבלן שלד בצפון").click();
    await expect(page.getByTestId("lead-next-step")).toContainText("الخطوة التالية");
    await expect(page.getByTestId("lead-industry")).toContainText("مقاول هيكل");
    await page.getByRole("button", { name: /إغلاق|סגירה/ }).first().click();
    await page.getByTestId("harness-agenda").click();
    await expect(page.getByTestId("agenda-count-missed")).toContainText("فائتة");
    await noPageOverflow(page);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.screenshot({ path: `test-results/leads-agenda-${info.project.name}-ar-dark.png`, fullPage: true });
  });
});
