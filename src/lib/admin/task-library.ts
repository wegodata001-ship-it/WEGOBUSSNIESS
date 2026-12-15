import { TASK_TYPE_LABELS, type TaskKind } from "@/lib/admin/palette";
import { DEFAULT_TASK_TYPE_IDS, LEGACY_TASK_TYPE_IDS, NO_TASK_TYPE, sanitizeTaskTypeId } from "@/lib/tasks/task-types";
import type { Task } from "@/types/task";
import type { TaskTemplate } from "@/types/task-template";

export type TaskLibraryItem = {
  id: string;
  title: string;
  description: string;
  /** Type id from the business's list ("GENERAL" = no type). */
  taskType: string;
  departmentId: string | null;
  source: "template" | "task";
  templateId: string | null;
};

export function taskLibraryKey(title: string, taskType: string) {
  return `${title.trim().toLowerCase().replace(/\s+/g, " ")}|${sanitizeTaskTypeId(taskType)}`;
}

export function mergeTaskLibrary(templates: TaskTemplate[], tasks: Task[]): TaskLibraryItem[] {
  const map = new Map<string, TaskLibraryItem>();
  for (const task of tasks) {
    const title = task.title.trim();
    if (!title) continue;
    const type = sanitizeTaskTypeId(task.taskType);
    const key = taskLibraryKey(title, type);
    if (map.has(key)) continue;
    map.set(key, {
      id: `task:${task.id}`,
      title,
      description: task.description,
      taskType: type,
      departmentId: task.departmentId,
      source: "task",
      templateId: task.templateId,
    });
  }
  for (const template of templates) {
    if (!template.active) continue;
    const title = template.title.trim();
    if (!title) continue;
    const type = sanitizeTaskTypeId(template.taskType);
    map.set(taskLibraryKey(title, type), {
      id: template.id,
      title,
      description: template.description,
      taskType: type,
      departmentId: template.departmentId,
      source: "template",
      templateId: template.id,
    });
  }
  return [...map.values()].sort((left, right) => left.title.localeCompare(right.title, "he"));
}

export function filterTaskLibrary(
  items: TaskLibraryItem[],
  query: string,
  taskType: string,
  departmentId: string,
) {
  const needle = query.trim().toLowerCase();
  return items.filter((item) => {
    if (taskType && item.taskType !== taskType) return false;
    if (departmentId && item.departmentId !== departmentId) return false;
    if (!needle) return true;
    return item.title.toLowerCase().includes(needle) || item.description.toLowerCase().includes(needle);
  });
}

const GROUP_ORDER: string[] = [...DEFAULT_TASK_TYPE_IDS, ...LEGACY_TASK_TYPE_IDS, NO_TASK_TYPE];

export function groupTaskLibrary(items: TaskLibraryItem[], labelOf?: (type: string) => string) {
  const groups = new Map<string, TaskLibraryItem[]>();
  for (const item of items) {
    const list = groups.get(item.taskType) ?? [];
    list.push(item);
    groups.set(item.taskType, list);
  }
  const rank = (type: string) => {
    const index = GROUP_ORDER.indexOf(type);
    return index < 0 ? GROUP_ORDER.length - 1 : index; // the business's own types before "no type"
  };
  return [...groups.keys()]
    .sort((left, right) => rank(left) - rank(right) || left.localeCompare(right))
    .map((type) => ({
      type,
      label: labelOf?.(type) || TASK_TYPE_LABELS[type as TaskKind] || type,
      items: groups.get(type) ?? [],
    }));
}
