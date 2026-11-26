import { addDays } from '../domain/dates';
import type { Block, DateStr, Subject } from '../domain/types';
import { len } from './intervals';

export interface DiffEntry {
  subjectId: string;
  deltaMin: number;
}

function minutesBySubject(blocks: Block[], from: DateStr, to: DateStr): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of blocks) {
    if (b.status !== 'geplant' || b.date < from || b.date > to) continue;
    out[b.subjectId] = (out[b.subjectId] ?? 0) + len(b);
  }
  return out;
}

/** Unterschied der geplanten Minuten je Fach in den 7 Tagen ab `from`. */
export function planDiff(oldBlocks: Block[], newBlocks: Block[], from: DateStr, days = 7): DiffEntry[] {
  const to = addDays(from, days - 1);
  const a = minutesBySubject(oldBlocks, from, to);
  const b = minutesBySubject(newBlocks, from, to);
  const ids = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...ids]
    .map((id) => ({ subjectId: id, deltaMin: (b[id] ?? 0) - (a[id] ?? 0) }))
    .filter((d) => Math.abs(d.deltaMin) >= 15)
    .sort((x, y) => y.deltaMin - x.deltaMin);
}

function hoursText(min: number): string {
  const h = Math.round((Math.abs(min) / 60) * 2) / 2; // auf halbe Stunden
  if (h === 0) return `${Math.round(Math.abs(min))} min`;
  return `${String(h).replace('.', ',')} h`;
}

/** "+2 h Mathe, −1 h Politik" */
export function diffText(diff: DiffEntry[], subjects: Subject[]): string[] {
  return diff.map((d) => {
    const name = subjects.find((s) => s.id === d.subjectId)?.name ?? d.subjectId;
    return `${d.deltaMin > 0 ? '+' : '−'}${hoursText(d.deltaMin)} ${name}`;
  });
}
