export interface Interval {
  start: number;
  end: number;
}

export function len(iv: Interval): number {
  return iv.end - iv.start;
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

export function merge(intervals: Interval[]): Interval[] {
  const sorted = intervals.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const iv of sorted) {
    const last = out[out.length - 1];
    if (last && iv.start <= last.end) last.end = Math.max(last.end, iv.end);
    else out.push({ ...iv });
  }
  return out;
}

/** Freie Intervalle = window minus busy */
export function subtract(window: Interval, busy: Interval[]): Interval[] {
  const out: Interval[] = [];
  let cur = window.start;
  for (const b of merge(busy)) {
    if (b.end <= cur) continue;
    if (b.start >= window.end) break;
    if (b.start > cur) out.push({ start: cur, end: Math.min(b.start, window.end) });
    cur = Math.max(cur, b.end);
    if (cur >= window.end) break;
  }
  if (cur < window.end) out.push({ start: cur, end: window.end });
  return out.filter((i) => i.end > i.start);
}

export function pad(iv: Interval, before: number, after: number): Interval {
  return { start: iv.start - before, end: iv.end + after };
}

/** Frühester Start ≥ earliest, an dem `duration` Minuten frei sind und das Ende ≤ latestEnd liegt. */
export function findSlot(
  free: Interval[],
  duration: number,
  earliest: number,
  latestEnd: number,
): Interval | null {
  for (const iv of free) {
    const s = Math.max(iv.start, earliest);
    const e = s + duration;
    if (e <= iv.end && e <= latestEnd) return { start: s, end: e };
  }
  return null;
}
