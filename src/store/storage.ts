import { createSeedState, defaultSettings } from '../domain/seed';
import type { AppState } from '../domain/types';

export const STORAGE_KEY = 'hsg-lernplan.v1';
export const TEST_STORAGE_KEY = 'hsg-lernplan.testmodus';

/** Ergänzt fehlende Felder (z. B. neue Einstellungen nach einem Update), ohne Daten zu verlieren. */
export function normalize(raw: unknown): AppState {
  const seed = createSeedState();
  if (!raw || typeof raw !== 'object') return seed;
  const r = raw as Partial<AppState>;
  if (r.version !== 1) throw new Error('Unbekannte Datenversion');
  const settings = { ...defaultSettings(), ...(r.settings ?? {}) };
  return {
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
  };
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
