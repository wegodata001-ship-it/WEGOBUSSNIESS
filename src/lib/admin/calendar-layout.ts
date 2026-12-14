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

/** How many cards may stand side by side in a day column of the given view (before "+X"). */
export function maxSideBySide(dayCount: number) {
  if (dayCount <= 1) return 6;
  if (dayCount <= 3) return 3;
  return 2;
}

/** At least this long (e.g. an 8-hour shift) → a narrow strip at the edge of the day, so it takes no card width. */
export const LONG_EVENT_MINUTES = 240;

/** Cards are never drawn shorter than this many minutes, so the layout must count them at this height too. */
export const MIN_EVENT_MINUTES = 20;

export type CardPlacement<T> = PlacedEvent<T> & { chipLane: boolean };
export type ClusterChip<T> = OverflowChip<T> & { all: T[] };

/**
 * Overlap groups (events overlapping directly or through a chain) are split into
 * columns; no card is ever put on top of another:
 * - a group that needs at most `maxCards` columns is shown whole (cols = columns needed);
 * - a bigger group shows `maxCardsWithChip` columns of cards plus one "+X" lane,
 *   whose chip lists the whole group.
 * Overlap is measured on the drawn height (at least `minMinutes`), not only the real one,
 * so a 5-minute task cannot hide under the next card.
 * Long events (`longMinutes` and more) do not take part: they become narrow strips in their own lanes.
 */
export function layoutCalendarDay<T>(
  events: Array<DayEventInput<T>>,
  options: { maxCards: number; maxCardsWithChip?: number; longMinutes?: number; minMinutes?: number },
) {
  const maxCards = Math.max(1, Math.floor(options.maxCards));
  const withChip = Math.max(1, Math.min(maxCards, Math.floor(options.maxCardsWithChip ?? maxCards - 1) || 1));
  const longMinutes = options.longMinutes ?? LONG_EVENT_MINUTES;
  const minMinutes = options.minMinutes ?? MIN_EVENT_MINUTES;
  const isLong = (event: DayEventInput<T>) => event.end - event.start >= longMinutes;

  const stripsLayout = layoutDayEvents(events.filter(isLong), Number.MAX_SAFE_INTEGER);
  const strips = stripsLayout.placed.map((event) => ({ ...event, lane: event.col }));
  const stripLanes = strips.reduce((most, event) => Math.max(most, event.lane + 1), 0);

  const shown = events
    .filter((event) => !isLong(event))
    .map((event) => ({ ...event, realEnd: event.end, end: Math.max(event.end, event.start + minMinutes) }));
  const realEnd = new Map(shown.map((event) => [event, event.realEnd]));
  const all = layoutDayEvents(shown.map((event) => ({ item: event, start: event.start, end: event.end })), Number.MAX_SAFE_INTEGER);

  // Group the columns found above back into overlap groups.
  const groups: Array<typeof all.placed> = [];
  let groupEnd = -Infinity;
  for (const entry of [...all.placed].sort((left, right) => left.start - right.start || left.col - right.col)) {
    if (!groups.length || entry.start >= groupEnd) {
      groups.push([entry]);
      groupEnd = entry.end;
    } else {
      groups[groups.length - 1].push(entry);
      groupEnd = Math.max(groupEnd, entry.end);
    }
  }

  const placed: Array<CardPlacement<T>> = [];
  const overflow: Array<ClusterChip<T>> = [];
  for (const group of groups) {
    const needed = group.reduce((most, entry) => Math.max(most, entry.col + 1), 0);
    const toPlaced = (entry: (typeof group)[number], cols: number, chipLane: boolean): CardPlacement<T> => ({
      item: entry.item.item, start: entry.start, end: Math.max(realEnd.get(entry.item) ?? entry.end, entry.start), col: entry.col, cols, chipLane,
    });
    if (needed <= maxCards) {
      for (const entry of group) placed.push(toPlaced(entry, needed, false));
      continue;
    }
    const hidden = group.filter((entry) => entry.col >= withChip);
    for (const entry of group) if (entry.col < withChip) placed.push(toPlaced(entry, withChip, true));
    overflow.push({
      start: Math.min(...hidden.map((entry) => entry.start)),
      end: Math.max(...hidden.map((entry) => entry.end)),
      col: withChip,
      cols: withChip,
      items: hidden.map((entry) => entry.item.item),
      all: group.map((entry) => entry.item.item),
    });
  }
  return { placed, overflow, strips, stripLanes };
}
