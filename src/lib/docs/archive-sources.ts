/**
 * Documents archive: where each file comes from, and the archive filters. Pure — the archive
 * page and tests use it. Files are never copied: task files and project system files are
 * listed where they are, by the same rules that let you open them.
 */

export const ARCHIVE_SOURCES = ["task", "project", "update", "quote", "business"] as const;
export type ArchiveSource = (typeof ARCHIVE_SOURCES)[number];

export type ArchiveRow = {
  /** Unique across sources ("doc:…", "task:…", "sys:…"). */
  key: string;
  source: ArchiveSource;
  /** "document" = archive upload (editable here); the others open through their own module. */
  origin: "document" | "taskFile" | "systemFile";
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
  uploaderName: string;
  createdAt: Date | null;
  category: string;
};

/** Source of an archive upload: a quote, a project document, or a business document. */
export function documentSource(doc: { category: string; projectId: string | null }): ArchiveSource {
  if (doc.category === "QUOTE") return "quote";
  if (doc.projectId) return "project";
  return "business";
}

/** A project system file: the document of a system update, or a project file. */
export function systemFileSource(file: { kind?: string | null }): ArchiveSource {
  return file.kind === "RELEASE" ? "update" : "project";
}

export type ArchiveFilters = {
  source: ArchiveSource | "";
  projectId: string;
  clientId: string;
  /** Free text on the client name (older documents have only a name). */
  clientText: string;
  employeeId: string;
  category: string;
};

export function filterArchive(
  rows: ArchiveRow[],
  filters: ArchiveFilters,
  options: { clientNameOf?: (clientId: string) => string; employeeUserId?: (employeeId: string) => string | null } = {},
) {
  const clientName = filters.clientId ? options.clientNameOf?.(filters.clientId)?.trim() ?? "" : "";
  const employeeUser = filters.employeeId ? options.employeeUserId?.(filters.employeeId) ?? null : null;
  const text = filters.clientText.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.source && row.source !== filters.source) return false;
    if (filters.projectId && row.projectId !== filters.projectId) return false;
    if (filters.clientId && row.clientId !== filters.clientId && !(clientName && !row.clientId && row.clientName.trim() === clientName)) return false;
    if (text && !row.clientName.toLowerCase().includes(text)) return false;
    if (filters.employeeId && row.uploadedByEmployeeId !== filters.employeeId && !(employeeUser && row.uploadedByUserId === employeeUser)) return false;
    if (filters.category && row.category !== filters.category) return false;
    return true;
  }).sort((left, right) => (right.createdAt?.getTime() ?? 0) - (left.createdAt?.getTime() ?? 0));
}

/** What the browser can show inline (the rest is downloaded). */
export function previewKind(contentType: string, name: string): "image" | "pdf" | null {
  if (/^image\/(png|jpe?g|gif|webp|svg\+xml)$/i.test(contentType) || /\.(png|jpe?g|gif|webp)$/i.test(name)) return "image";
  if (/pdf/i.test(contentType) || /\.pdf$/i.test(name)) return "pdf";
  return null;
}
