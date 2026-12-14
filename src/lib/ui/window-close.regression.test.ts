/**
 * Windows (modal / dialog / drawer / bottom sheet) close only from their own X or
 * cancel / close button — never from Esc or a click outside.
 * Menus, the date picker, choice lists and tooltips are not windows and may still close
 * on an outside click; they are listed in NOT_WINDOWS.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(process.cwd(), "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "dev" ? [] : walk(full);
    return full.endsWith(".tsx") ? [full] : [];
  });
}

const rel = (file: string) => relative(ROOT, file).replace(/\\/g, "/");

/** Dropdowns, pickers, choice lists, navigation menus, the floating accessibility panel. */
const NOT_WINDOWS = new Set([
  "components/admin/action-select.tsx#ActionSelect",
  "components/admin/category-picker.tsx",
  "components/tasks/inline-choice-badge.tsx",
  "components/tasks/client-picker.tsx",
  "components/work-log/work-subject-picker.tsx",
  "components/ui/date-fields.tsx",
  "components/layout/app-shell.tsx",
  "components/layout/mobile-nav.tsx",
  "components/a11y/accessibility-widget.tsx",
]);

/** The windows themselves: none may close on Esc or a backdrop click. */
const WINDOWS = [
  "components/admin/ui.tsx",
  "components/admin/work-task-panel.tsx",
  "components/employee/employee-task-sheet.tsx",
  "components/tasks/task-detail-drawer.tsx",
  "components/pwa/install-app-button.tsx",
  "components/admin/projects-view.tsx",
  "components/tasks/task-files-panel.tsx",
  "components/admin/task-form-assets.tsx",
  "components/ui/confirm-delete.tsx",
];

const ESC_CLOSE = /key\s*===\s*"Escape"\)\s*(onClose|close|set\w*\((false|null)\))/;
/** A full-screen layer (absolute/fixed inset-0) that is clickable. */
const BACKDROP_CLICK = /<button[^>]*(absolute|fixed) inset-0[^>]*onClick=/;

for (const file of WINDOWS) {
  const text = readFileSync(join(ROOT, file), "utf8");
  assert.equal(ESC_CLOSE.test(text), false, `${file}: Esc must not close a window`);
  assert.equal(BACKDROP_CLICK.test(text), false, `${file}: a click outside must not close a window`);
}

// The shared Modal: a dim, non-interactive backdrop; X in the header still closes.
const ui = readFileSync(join(ROOT, "components/admin/ui.tsx"), "utf8");
const modal = ui.slice(ui.indexOf("export function Modal("), ui.indexOf("export function ModalSection("));
assert.ok(modal.includes("data-window-backdrop"), "Modal keeps a backdrop");
assert.equal(/Escape/.test(modal), false, "Modal: no Esc handling");
assert.ok(/<button type="button" onClick=\{onClose\}/.test(modal), "Modal: the X button closes");

// Any other full-screen clickable layer must belong to a menu / picker, not a window.
for (const file of walk(join(ROOT, "components"))) {
  const name = rel(file);
  if (NOT_WINDOWS.has(name) || WINDOWS.includes(name)) continue;
  const text = readFileSync(file, "utf8");
  if (name === "components/admin/action-select.tsx") {
    const mini = text.slice(text.indexOf("export function MiniModal("));
    assert.equal(BACKDROP_CLICK.test(mini), false, "MiniModal: a click outside must not close it");
    continue;
  }
  assert.equal(BACKDROP_CLICK.test(text), false, `${name}: new window closes on an outside click`);
  assert.equal(/key\s*===\s*"Escape"\)\s*onClose\(\)/.test(text), false, `${name}: new window closes on Esc`);
}

// Every delete asks through the shared confirmation (red "delete" + "cancel"), never the browser box.
for (const file of [...walk(join(ROOT, "components")), ...walk(join(ROOT, "app"))]) {
  const name = rel(file);
  if (name === "components/ui/confirm-delete.tsx") continue;
  const text = readFileSync(file, "utf8");
  for (const match of text.matchAll(/window\.confirm\(([^)]*)\)/g)) {
    assert.ok(/forms\.unsaved\.confirmClose/.test(match[1]), `${name}: use confirmDelete() instead of window.confirm(${match[1]})`);
  }
}
const host = readFileSync(join(ROOT, "components/ui/confirm-delete.tsx"), "utf8");
assert.ok(host.includes("bg-red-600") && host.includes("confirmDelete.body"), "the confirmation has a red delete button and the shared text");
const shell = readFileSync(join(ROOT, "components/layout/app-shell.tsx"), "utf8");
assert.ok(shell.includes("<ConfirmDeleteHost />"), "the app shell mounts the confirmation");
// Meetings ask before deleting (they used to go at once).
assert.ok(/async function removeMeeting[\s\S]{0,200}confirmDelete\(/.test(readFileSync(join(ROOT, "components/admin/meetings-view.tsx"), "utf8")), "meeting delete asks first");
assert.ok(/onDelete=\{async \(\) => \{\s*if \(!\(await confirmDelete\(/.test(readFileSync(join(ROOT, "components/admin/schedule-section.tsx"), "utf8")), "schedule meeting delete asks first");

console.log("WINDOW_CLOSE_REGRESSION_PASS");
