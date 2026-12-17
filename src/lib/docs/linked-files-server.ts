/**
 * Files that live in other modules, listed in the documents archive: task files ("קבצים
 * וקישורים" of a task) and project system files (incl. system-update documents). Read only —
 * nothing is copied. Each file is listed only when its own module would let the viewer open
 * it: task files by the task-chat rule (same as the download endpoint), system files by
 * canViewProjectSystem + the project visibility rules.
 */
import { canViewProjectSystem } from "@/lib/admin/project-system-write";
import { canAccessTaskChat } from "@/lib/admin/task-access";
import { isTaskSoftDeleted } from "@/lib/admin/task-delete-rules";
import type { ServerActor } from "@/lib/auth/server-actor";
import { systemFileSource, type ArchiveSource } from "@/lib/docs/archive-sources";
import { getAdminDb } from "@/lib/firebase/admin";
import { toProject, toTask, toTaskAttachment } from "@/lib/firebase/converters";
import { projectSystemFilesPath, projectsPath, taskAttachmentsPath, tasksPath } from "@/lib/firebase/paths";
import { filterProjectsForActor } from "@/lib/permissions/project-access";

export type LinkedFile = {
  key: string;
  source: ArchiveSource;
  origin: "taskFile" | "systemFile";
  id: string;
  name: string;
  contentType: string;
  size: number;
  projectId: string | null;
  clientId: string | null;
  clientName: string;
  taskId: string | null;
  taskTitle: string;
  uploadedByUserId: string;
  uploadedByEmployeeId: string | null;
  createdAt: string | null;
};

/** Reads in small batches so a business with many tasks does not open hundreds of reads at once. */
async function inBatches<T, R>(items: T[], size: number, run: (item: T) => Promise<R>) {
  const out: R[] = [];
  for (let index = 0; index < items.length; index += size) {
    out.push(...(await Promise.all(items.slice(index, index + size).map(run))));
  }
  return out;
}

function iso(value: Date | null) {
  return value ? value.toISOString() : null;
}

export async function listLinkedFiles(actor: ServerActor, businessId: string) {
  const db = getAdminDb();
  const [taskSnap, projectSnap] = await Promise.all([
    db.collection(tasksPath(businessId)).get(),
    db.collection(projectsPath(businessId)).get(),
  ]);
  const allProjects = projectSnap.docs.map((doc) => toProject(doc.id, doc.data()));
  const projectById = new Map(allProjects.map((project) => [project.id, project]));

  const tasks = taskSnap.docs
    .map((doc) => toTask(doc.id, doc.data()))
    .filter((task) => !isTaskSoftDeleted(task) && canAccessTaskChat(actor, task));

  const taskFiles = (await inBatches(tasks, 25, async (task) => {
    const snap = await db.collection(taskAttachmentsPath(businessId, task.id)).get();
    const project = task.projectId ? projectById.get(task.projectId) : undefined;
    const clientId = task.clientId ?? project?.clientId ?? null;
    const clientName = (task.clientName ?? "") || (project?.clientName ?? "");
    return snap.docs.map((doc): LinkedFile => {
      const file = toTaskAttachment(doc.id, doc.data());
      return {
        key: `task:${task.id}:${file.id}`,
        source: "task",
        origin: "taskFile",
        id: file.id,
        name: file.name || file.fileName,
        contentType: file.contentType,
        size: file.size,
        projectId: task.projectId ?? file.projectId ?? null,
        clientId,
        clientName,
        taskId: task.id,
        taskTitle: task.title,
        uploadedByUserId: file.uploadedByUserId,
        uploadedByEmployeeId: file.uploadedByEmployeeId,
        createdAt: iso(file.createdAt),
      };
    });
  })).flat();

  let systemFiles: LinkedFile[] = [];
  if (canViewProjectSystem(actor)) {
    const visibleTasks = taskSnap.docs.map((doc) => toTask(doc.id, doc.data())).filter((task) => !isTaskSoftDeleted(task));
    const projects = filterProjectsForActor(actor, allProjects, visibleTasks);
    systemFiles = (await inBatches(projects, 25, async (project) => {
      const snap = await db.collection(projectSystemFilesPath(businessId, project.id)).get();
      return snap.docs.map((doc): LinkedFile => {
        const data = doc.data();
        const createdAt = data.createdAt && typeof data.createdAt.toDate === "function" ? data.createdAt.toDate() as Date : null;
        return {
          key: `sys:${project.id}:${doc.id}`,
          source: systemFileSource({ kind: data.kind === "RELEASE" ? "RELEASE" : null }),
          origin: "systemFile",
          id: doc.id,
          name: String(data.name || data.fileName || ""),
          contentType: String(data.contentType ?? ""),
          size: Number(data.size ?? 0),
          projectId: project.id,
          clientId: project.clientId ?? null,
          clientName: project.clientName ?? "",
          taskId: null,
          taskTitle: "",
          uploadedByUserId: String(data.uploadedByUserId ?? ""),
          uploadedByEmployeeId: typeof data.uploadedByEmployeeId === "string" ? data.uploadedByEmployeeId : null,
          createdAt: iso(createdAt),
        };
      });
    })).flat();
  }

  return { ok: true as const, files: [...taskFiles, ...systemFiles] };
}
