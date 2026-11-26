import { describe, expect, it } from 'vitest';
import { createSeedState } from '../domain/seed';
import type { AppState, Block, CalEvent } from '../domain/types';
import { clockAt, onboardedState } from '../planner/testkit';
import { startupCheck } from './actions';
import { normalize } from './storage';

/** Gespeicherter Stand aus der ersten Version: mit Mathe, FiBu-Vorlesungen und Spanisch. */
function oldStoredState(): AppState {
  const s = onboardedState();
  const t = (h: number, m = 0) => h * 60 + m;
  const old: CalEvent[] = [
    { id: 'seed-3', title: 'Mathematik mit Statistik A', date: '2026-12-01', start: t(10, 15), end: t(12), subjectId: 'mathe', kind: 'vorlesung', source: 'seed', nachbereitung: true },
    { id: 'seed-4', title: 'Grundlagen der Finanzbuchhaltung', date: '2026-12-01', start: t(18, 15), end: t(21), subjectId: 'fibu', kind: 'vorlesung', source: 'seed', nachbereitung: true },
    { id: 'seed-7', title: 'Spanisch B1', date: '2026-12-03', start: t(8, 15), end: t(12), subjectId: null, kind: 'vorlesung', source: 'seed', nachbereitung: false },
    { id: 'seed-8', title: 'Mathe-Übung', date: '2026-12-03', start: t(12, 15), end: t(14), subjectId: 'mathe', kind: 'uebung', source: 'seed', nachbereitung: true },
  ];
  const nb = (ev: CalEvent, date: string, status: Block['status']): Block => ({
    id: `nb_${ev.id}`, date, start: t(12, 15), end: t(12, 45), subjectId: ev.subjectId!, type: 'nachbereitung',
    role: 'nachbereitung', reason: '', status, sourceEventId: ev.id,
  });
  return {
    ...s,
    events: [...s.events, ...old],
    blocks: [...s.blocks, nb(old[0], '2026-12-01', 'geplant'), nb(old[1], '2026-12-02', 'geplant'), nb(old[3], '2026-12-03', 'erledigt')],
    appliedMigrations: undefined,
  };
}

describe('Daten-Umstellung: Mathe, FiBu-Vorlesungen und Spanisch entfernt', () => {
  const migrated = normalize(JSON.parse(JSON.stringify(oldStoredState())));

  it('entfernt die Termine und ihre offenen Nachbereitungen, behält Erledigtes', () => {
    expect(migrated.events.some((e) => e.subjectId === 'mathe' || e.title.startsWith('Spanisch'))).toBe(false);
    expect(migrated.events.some((e) => e.subjectId === 'fibu')).toBe(false);
    expect(migrated.events.some((e) => e.id === 'seed-privatrecht-0701')).toBe(true); // anderes bleibt
    expect(migrated.blocks.some((b) => b.sourceEventId === 'seed-3' || b.sourceEventId === 'seed-4')).toBe(false);
    expect(migrated.blocks.find((b) => b.sourceEventId === 'seed-8')?.status).toBe('erledigt');
    expect(migrated.pendingReplan).toMatch(/Mathe/);
  });

  it('läuft nur einmal', () => {
    const again = normalize(JSON.parse(JSON.stringify({ ...migrated, events: [...migrated.events, oldStoredState().events.at(-1)!] })));
    expect(again.events.some((e) => e.title === 'Mathe-Übung')).toBe(true); // bewusst neu eingetragener Termin bleibt
  });

  it('plant beim nächsten Start neu und meldet es', () => {
    const res = startupCheck({ ...migrated, lastOpenDate: '2026-11-26' }, clockAt('2026-11-26', 20 * 60));
    expect(res.state.pendingReplan).toBeUndefined();
    expect(res.notice?.title).toMatch(/Mathe, FiBu-Vorlesungen und Spanisch entfernt/);
    // Die frühere Mathe-Vorlesung (Di 01.12., 10:15–12:00) ist jetzt Lernzeit.
    expect(
      res.state.blocks.some((b) => b.date === '2026-12-01' && b.start < 12 * 60 && b.end > 10 * 60 + 15 && b.type !== 'nachbereitung'),
    ).toBe(true);
    expect(res.state.blocks.some((b) => b.sourceEventId === 'seed-3' || b.sourceEventId === 'seed-4')).toBe(false);
  });

  it('frische Installation: keine Umstellung nötig', () => {
    const fresh = normalize(JSON.parse(JSON.stringify(createSeedState())));
    expect(fresh.pendingReplan).toBeUndefined();
  });
});
