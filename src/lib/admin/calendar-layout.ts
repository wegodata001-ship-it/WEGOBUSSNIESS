/**
 * Side-by-side layout of one day's events in the hourly calendar.
 * Events that overlap (directly or through a chain) form a cluster; each cluster
 * is split into columns. When a cluster needs more columns than fit, the last
 * visible column becomes a "+N" chip that lists the hidden events.
 */

export type DayEventInput<T> = { item: T; start: number; end: number };

export type PlacedEvent<T> = { item: T; start: number; end: number; col: number; cols: number };

export type OverflowChip<T> = { start: number; end: number; col: number; cols: number; items: T[] };

export function layoutDayEvents<T>(events: Array<DayEventInput<T>>, maxCols: number) {
  const limit = Math.max(1, Math.floor(maxCols));
  // Earlier first; for the same start, the longer one first (it gets the first column).
  const sorted = [...events]
    .map((event) => ({ ...event, end: Math.max(event.end, event.start + 1) }))
    .sort((left, right) => left.start - right.start || right.end - left.end);

  const clusters: Array<Array<{ event: (typeof sorted)[number]; col: number }>> = [];
  let current: Array<{ event: (typeof sorted)[number]; col: number }> = [];
  let columnsEnd: number[] = [];
  let clusterEnd = -Infinity;

  for (const event of sorted) {
    if (event.start >= clusterEnd && current.length) {
      clusters.push(current);
      current = [];
      columnsEnd = [];
    }
    let col = columnsEnd.findIndex((end) => end <= event.start);
    if (col === -1) col = columnsEnd.length;
    columnsEnd[col] = event.end;
    current.push({ event, col });
    clusterEnd = current.length === 1 ? event.end : Math.max(clusterEnd, event.end);
  }
  if (current.length) clusters.push(current);

  const placed: Array<PlacedEvent<T>> = [];
  const overflow: Array<OverflowChip<T>> = [];
  for (const cluster of clusters) {
    const needed = Math.max(...cluster.map((entry) => entry.col)) + 1;
    if (needed <= limit) {
      for (const { event, col } of cluster) placed.push({ item: event.item, start: event.start, end: event.end, col, cols: needed });
      continue;
    }
    // Keep limit-1 columns, the last column shows "+N".
    const hidden: typeof cluster = [];
    for (const entry of cluster) {
      if (entry.col < limit - 1) placed.push({ item: entry.event.item, start: entry.event.start, end: entry.event.end, col: entry.col, cols: limit });
      else hidden.push(entry);
    }
    overflow.push({
      start: Math.min(...hidden.map((entry) => entry.event.start)),
      end: Math.max(...hidden.map((entry) => entry.event.end)),
      col: limit - 1,
      cols: limit,
      items: hidden.map((entry) => entry.event.item),
    });
  }
  return { placed, overflow };
}

/** How many events can stand side by side in a day column of the given view. */
export function maxSideBySide(dayCount: number) {
  if (dayCount <= 1) return 4;
  if (dayCount <= 3) return 3;
  return 2;
}

/** At least this long (e.g. an 8-hour shift) → drawn in the background, so it hides nothing. */
export const LONG_EVENT_MINUTES = 240;

/**
 * Day layout where very long events go to a faint background layer (laid out among
 * themselves) and the shorter ones are laid out on top of them, as if the long ones
 * were not there. A day with only long events lays them out normally.
 */
export function layoutDayWithBackground<T>(events: Array<DayEventInput<T>>, maxCols: number, longMinutes = LONG_EVENT_MINUTES) {
  const isLong = (event: DayEventInput<T>) => event.end - event.start >= longMinutes;
  const long = events.filter(isLong);
  const short = events.filter((event) => !isLong(event));
  if (!long.length || !short.length) return { ...layoutDayEvents(events, maxCols), background: [] as Array<PlacedEvent<T>> };
  const front = layoutDayEvents(short, maxCols);
  const back = layoutDayEvents(long, maxCols);
  return { placed: front.placed, overflow: [...front.overflow, ...back.overflow], background: back.placed };
}

/** Every event that is going on at some point inside [from, to) — for the "+X" list of that hour. */
export function eventsDuring<T>(events: Array<DayEventInput<T>>, from: number, to: number) {
  return events
    .filter((event) => event.start < to && Math.max(event.end, event.start + 1) > from)
    .sort((left, right) => left.start - right.start || right.end - left.end)
    .map((event) => event.item);
}
