// Hilfen für Tests und den Plan-Bericht (nicht Teil der App-Oberfläche).
import { addDays, dateRange, fmtDay, fmtTime } from '../domain/dates';
import { createSeedState } from '../domain/seed';
import type { AppState, Block, DateStr } from '../domain/types';
import type { Clock } from '../store/actions';
import { completeOnboarding } from '../store/actions';
import { len } from './intervals';

export function clockAt(today: DateStr, nowMin = 8 * 60): Clock {
  return { today, nowMin, iso: `${today}T${fmtTime(nowMin)}:00.000Z` };
}

/** Frischer Zustand nach dem Erststart (Selbsteinschätzung für alle Fächer gleich). */
export function onboardedState(
  abdeckung = 2,
  verstaendnis = 3,
  today: DateStr = '2026-11-26',
  mutate?: (s: AppState) => void,
): AppState {
  const s = createSeedState();
  mutate?.(s);
  const values: Record<string, { abdeckung: number; verstaendnis: number }> = {};
  s.subjects.forEach((x) => (values[x.id] = { abdeckung, verstaendnis }));
  return completeOnboarding(s, values, clockAt(today)).state;
}

export function minutesBy(blocks: Block[], pred: (b: Block) => boolean = () => true): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of blocks) if (pred(b)) out[b.subjectId] = (out[b.subjectId] ?? 0) + len(b);
  return out;
}

export function planReport(state: AppState, from: DateStr, to: DateStr): string {
  const lines: string[] = [];
  const name = (id: string) => state.subjects.find((x) => x.id === id)?.name ?? id;
  for (const d of dateRange(from, to)) {
    const bs = state.blocks.filter((b) => b.date === d);
    const evs = state.events.filter((e) => e.date === d);
    const ex = state.exams.filter((e) => e.date === d);
    const parts = [
      ...evs.map((e) => ({ s: e.start, t: `[${fmtTime(e.start)}-${fmtTime(e.end)} ${e.title.slice(0, 12)}]` })),
      ...ex.map((e) => ({ s: e.start, t: `**PRÜFUNG ${name(e.subjectId)} ${fmtTime(e.start)}**` })),
      ...bs.map((b) => ({
        s: b.start,
        t: `${fmtTime(b.start)}-${fmtTime(b.end)} ${name(b.subjectId)}/${b.type.slice(0, 4)}${b.role === 'luecke' ? '*' : ''}`,
      })),
    ].sort((a, b) => a.s - b.s);
    const total = bs.reduce((a, b) => a + len(b), 0);
    lines.push(`${fmtDay(d).padEnd(10)} ${String(Math.round(total)).padStart(4)}m  ${parts.map((p) => p.t).join('  ')}`);
  }
  return lines.join('\n');
}

export function nextDay(d: DateStr): DateStr {
  return addDays(d, 1);
}
