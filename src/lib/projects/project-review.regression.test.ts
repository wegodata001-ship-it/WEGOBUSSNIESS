import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

// The bell notification of a project an employee added opens that project.
const server = read("src/lib/work-catalog/server.ts");
assert.match(server, /href: `\/projects\/\$\{ref\.id\}`/);
assert.match(server, /type: "project\.review"/);

// Approving: only who may manage projects, and it goes to the activity log.
const approve = server.slice(server.indexOf("export async function approveProject"), server.indexOf("export async function approveTaskReview"));
assert.match(approve, /if \(!canManageProjects\(actor\)\) return \{ ok: false, error: "FORBIDDEN", status: 403 \}/);
assert.match(approve, /action: "approveProject"/);

// Employees still cannot edit a project.
const mutate = read("src/app/api/business/mutate/route.ts");
assert.match(mutate, /action === "createProject" \|\| action === "updateProject"\) \{\s*const denied = need\("projects\.manage"\);/);

// Projects page: "pending" tag + approve on the card, and a "ממתינים לאישור (X)" filter by the tiles.
const view = read("src/components/admin/projects-view.tsx");
assert.match(view, /project\.needsManagerReview && business\?\.id \? \(\s*<div className="mb-2">\s*<ReviewBadge/);
assert.match(view, /data-testid="projects-pending-filter"/);
assert.match(view, /if \(pendingOnly && !project\.needsManagerReview\) return false;/);
assert.match(view, /projects\.pendingFilter/);

// Project card: top bar "added by … and waiting for approval" with "אישור".
const workspace = read("src/components/admin/project-workspace.tsx");
assert.match(workspace, /project\.needsManagerReview && business\?\.id \? \(\s*<ProjectReviewBanner/);
const banner = read("src/components/projects/project-review-banner.tsx");
assert.match(banner, /projects\.pendingBanner/);
assert.match(banner, /canApprove \?/);

for (const locale of ["he", "ar"]) {
  const messages = read(`src/lib/i18n/${locale}.ts`);
  for (const key of ["projects.pendingFilter", "projects.pendingBanner", "projects.pendingBannerUnknown", "meetings.moreCount", "meetings.duringHour"]) {
    assert.ok(messages.includes(`"${key}"`), `${locale}: ${key}`);
  }
}
assert.match(read("src/lib/i18n/he.ts"), /"projects\.pendingBanner": "הפרויקט נוסף על ידי \{name\} וממתין לאישור"/);

console.log("project-review.regression.test.ts: OK");
