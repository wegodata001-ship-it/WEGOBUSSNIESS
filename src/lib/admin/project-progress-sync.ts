/**
 * Manual project.progress (set in project edit) is the source of truth for cards.
 * Do not overwrite it from task completion ratios — that wiped values like 100% → 0%.
 * Kept as a no-op so existing call sites remain safe.
 */
export async function syncProjectProgressFromTasks(
  ..._args: [businessId: string, projectId: string | null | undefined]
) {
  void _args;
}
