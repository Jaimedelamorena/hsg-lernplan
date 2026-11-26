import { diffDays } from '../domain/dates';
import type { AppState, DateStr, Session } from '../domain/types';

export interface RatingPoint {
  date: DateStr;
  verstaendnis: number;
  abdeckung: number;
  ertrag: number;
  readiness: number; // Stand nach dieser Bewertung (0–1)
  initial?: boolean;
}

interface Entry {
  date: DateStr;
  verstaendnis: number;
  abdeckung: number;
  ertrag: number;
  order: number;
}

function entriesFor(state: AppState, subjectId: string, upTo: DateStr): Entry[] {
  const out: Entry[] = [];
  const init = state.initial[subjectId];
  if (init) out.push({ date: init.date, verstaendnis: init.verstaendnis, abdeckung: init.abdeckung, ertrag: 10, order: -1 });
  state.sessions
    .filter((s) => s.subjectId === subjectId && s.date <= upTo)
    .forEach((s, i) => out.push({ date: s.date, verstaendnis: s.verstaendnis, abdeckung: s.abdeckung, ertrag: s.ertrag, order: i }));
  return out;
}

/**
 * Vorbereitungsstand R (0–1) eines Fachs an einem Tag.
 * R = gewichteter Mittelwert aus Verständnis und Abdeckung aller Bewertungen.
 * Gewicht einer Bewertung = (0,25 + 0,75 · Ertrag/10) · 0,5^(Alter / Halbwertszeit):
 * neuere Sessions zählen stärker, eine ertragreiche Session zählt stärker als eine schwache.
 * Die Selbsteinschätzung beim Start zählt wie eine Session mit vollem Ertrag.
 */
export function readinessOf(state: AppState, subjectId: string, today: DateStr): number {
  const entries = entriesFor(state, subjectId, today);
  return weighted(entries, today, state.settings.halfLifeDays, state.settings.mixVerstaendnis);
}

function weighted(entries: Entry[], today: DateStr, halfLife: number, mix: number): number {
  if (entries.length === 0) return 0;
  let sw = 0;
  let sr = 0;
  for (const e of entries) {
    const age = Math.max(0, diffDays(e.date, today));
    const w = (0.25 + 0.75 * (e.ertrag / 10)) * Math.pow(0.5, age / halfLife);
    sw += w;
    sr += w * ((mix * e.verstaendnis + (1 - mix) * e.abdeckung) / 10);
  }
  return sw > 0 ? Math.min(1, Math.max(0, sr / sw)) : 0;
}

/** Verlauf: Stand nach jeder Bewertung (für das Dashboard) */
export function ratingHistory(state: AppState, subjectId: string): RatingPoint[] {
  const all = entriesFor(state, subjectId, '9999-12-31').sort((a, b) =>
    a.date === b.date ? a.order - b.order : a.date < b.date ? -1 : 1,
  );
  return all.map((e, i) => ({
    date: e.date,
    verstaendnis: e.verstaendnis,
    abdeckung: e.abdeckung,
    ertrag: e.ertrag,
    readiness: weighted(all.slice(0, i + 1), e.date, state.settings.halfLifeDays, state.settings.mixVerstaendnis),
    initial: e.order === -1,
  }));
}

/** Letzte Werte für Verständnis/Abdeckung als Vorbelegung der Regler */
export function lastRatings(state: AppState, subjectId: string): { verstaendnis: number; abdeckung: number } {
  const sessions: Session[] = state.sessions
    .filter((s) => s.subjectId === subjectId)
    .sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date < b.date ? -1 : 1));
  const last = sessions[sessions.length - 1];
  if (last) return { verstaendnis: last.verstaendnis, abdeckung: last.abdeckung };
  const init = state.initial[subjectId];
  return init ? { verstaendnis: init.verstaendnis, abdeckung: init.abdeckung } : { verstaendnis: 0, abdeckung: 0 };
}
