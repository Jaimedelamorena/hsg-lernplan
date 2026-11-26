import { createSeedState, defaultSettings } from '../domain/seed';
import type { AppState, CalEvent } from '../domain/types';

export const STORAGE_KEY = 'hsg-lernplan.v1';
export const TEST_STORAGE_KEY = 'hsg-lernplan.testmodus';

/**
 * Einmalige Umstellungen gespeicherter Daten. Jede läuft genau einmal; danach wird beim nächsten Start
 * ab morgen neu geplant (erledigte Blöcke und Logbuch bleiben unangetastet).
 */
const MIGRATIONS: { id: string; label: string; apply: (s: AppState) => AppState }[] = [
  {
    id: '2026-11-26-ohne-mathe-fibu-spanisch',
    label: 'Mathe, FiBu-Vorlesungen und Spanisch entfernt',
    apply: (s) => {
      const drop = (e: CalEvent) =>
        e.source === 'seed' &&
        ((e.subjectId === 'mathe' && (e.kind === 'vorlesung' || e.kind === 'uebung')) ||
          (e.subjectId === 'fibu' && e.kind === 'vorlesung') ||
          (e.subjectId === null && e.title.startsWith('Spanisch')));
      const removed = new Set(s.events.filter(drop).map((e) => e.id));
      if (removed.size === 0) return s;
      return {
        ...s,
        events: s.events.filter((e) => !removed.has(e.id)),
        // offene Nachbereitungen dieser Termine entfallen; erledigte bleiben im Logbuch
        blocks: s.blocks.filter((b) => !(b.sourceEventId && removed.has(b.sourceEventId) && b.status !== 'erledigt')),
      };
    },
  },
];

function migrate(s: AppState): AppState {
  const applied = new Set(s.appliedMigrations ?? []);
  let out = s;
  const labels: string[] = [];
  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    const next = m.apply(out);
    if (next !== out) labels.push(m.label);
    out = next;
    applied.add(m.id);
  }
  out = { ...out, appliedMigrations: [...applied] };
  if (labels.length && out.onboarded) out.pendingReplan = labels.join(', ');
  return out;
}

/** Ergänzt fehlende Felder (z. B. neue Einstellungen nach einem Update), ohne Daten zu verlieren. */
export function normalize(raw: unknown): AppState {
  const seed = createSeedState();
  if (!raw || typeof raw !== 'object') return seed;
  const r = raw as Partial<AppState>;
  if (r.version !== 1) throw new Error('Unbekannte Datenversion');
  const settings = { ...defaultSettings(), ...(r.settings ?? {}) };
  return migrate({
    ...seed,
    ...r,
    version: 1,
    settings,
    subjects: Array.isArray(r.subjects) && r.subjects.length ? r.subjects : seed.subjects,
    exams: Array.isArray(r.exams) && r.exams.length ? r.exams : seed.exams,
    events: Array.isArray(r.events) ? r.events : seed.events,
    blocks: Array.isArray(r.blocks) ? r.blocks : [],
    sessions: Array.isArray(r.sessions) ? r.sessions : [],
    feedback: Array.isArray(r.feedback) ? r.feedback : [],
    initial: r.initial ?? {},
    changeLog: Array.isArray(r.changeLog) ? r.changeLog : [],
    planMeta: r.planMeta ?? null,
    lastOpenDate: r.lastOpenDate ?? null,
    onboarded: !!r.onboarded,
    appliedMigrations: Array.isArray(r.appliedMigrations) ? r.appliedMigrations : [],
  });
}

export function loadState(key: string): AppState {
  try {
    const txt = localStorage.getItem(key);
    if (!txt) return createSeedState();
    return normalize(JSON.parse(txt));
  } catch {
    return createSeedState();
  }
}

export function saveState(key: string, state: AppState): void {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    /* Speicher voll oder gesperrt: App läuft weiter, Export bleibt möglich */
  }
}

export function exportJson(state: AppState): string {
  return JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2);
}

export function importJson(text: string): AppState {
  return normalize(JSON.parse(text));
}
