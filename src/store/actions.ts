import { addDays, fmtDay, fmtHours } from '../domain/dates';
import type {
  AppState,
  CalEvent,
  DateStr,
  Exam,
  Feedback,
  InitialAssessment,
  Session,
  Settings,
  Subject,
} from '../domain/types';
import { diffText, planDiff } from '../planner/diff';
import { len } from '../planner/intervals';
import { replan } from '../planner/planner';

/** Aktueller Zeitpunkt, als Parameter, damit alles testbar bleibt. */
export interface Clock {
  today: DateStr;
  nowMin: number;
  iso: string;
}

export interface ActionResult {
  state: AppState;
  /** Kurzer Hinweis, was sich durch die Neuplanung geändert hat */
  notice: { title: string; lines: string[] } | null;
}

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function firstPlanDay(state: AppState, clock: Clock): DateStr {
  return clock.today < state.settings.planStart ? state.settings.planStart : clock.today;
}

function tomorrowOrStart(state: AppState, clock: Clock): DateStr {
  const t = addDays(clock.today, 1);
  return t < state.settings.planStart ? state.settings.planStart : t;
}

/** Plant ab `from` neu und hängt eine Änderungszusammenfassung an. */
export function withReplan(state: AppState, trigger: string, from: DateStr, clock: Clock, extra: string[] = []): ActionResult {
  const res = replan(state, { today: clock.today, from, nowMin: clock.nowMin, computedAt: clock.iso });
  const diff = planDiff(state.blocks, res.blocks, from);
  const lines = [...extra, ...diffText(diff, state.subjects)];
  const shownLines = lines.length > 0 ? lines : ['Keine größeren Änderungen in den nächsten 7 Tagen.'];
  const next: AppState = {
    ...state,
    blocks: res.blocks,
    planMeta: res.meta,
    changeLog: [{ at: clock.iso, trigger, lines: shownLines }, ...state.changeLog].slice(0, 60),
  };
  return { state: next, notice: { title: `Neu geplant: ${trigger}`, lines: shownLines } };
}

export function completeOnboarding(
  state: AppState,
  values: Record<string, { abdeckung: number; verstaendnis: number }>,
  clock: Clock,
): ActionResult {
  const initial: Record<string, InitialAssessment> = {};
  for (const [id, v] of Object.entries(values)) initial[id] = { ...v, date: clock.today };
  const s: AppState = { ...state, onboarded: true, initial, lastOpenDate: clock.today };
  const res = withReplan(s, 'Startplan erstellt', firstPlanDay(s, clock), clock);
  return { state: res.state, notice: { title: 'Dein Plan steht', lines: ['Plan bis zur letzten Prüfung erstellt.'] } };
}

/** Beim ersten Öffnen an einem neuen Tag: offene Blöcke der Vortage als verpasst markieren und neu verteilen. */
export function newDayCheck(state: AppState, clock: Clock): ActionResult {
  if (!state.onboarded || state.lastOpenDate === clock.today) return { state, notice: null };
  let missed = 0;
  let missedMin = 0;
  const blocks = state.blocks.map((b) => {
    if (b.date < clock.today && b.status === 'geplant') {
      missed += 1;
      missedMin += len(b);
      return { ...b, status: 'verpasst' as const };
    }
    return b;
  });
  const s: AppState = { ...state, blocks, lastOpenDate: clock.today };
  if (clock.today < state.settings.planStart && missed === 0) return { state: s, notice: null };
  const extra =
    missed > 0
      ? [`${missed} verpasste${missed === 1 ? 'r' : ''} Block${missed === 1 ? '' : 'e'} (${fmtHours(missedMin)} h) neu verteilt.`]
      : [];
  const res = withReplan(s, 'Neuer Tag', firstPlanDay(s, clock), clock, extra);
  return res;
}

/**
 * Beim Start und beim Zurückkehren in die App: neuer Tag? Und steht nach einer Daten-Umstellung
 * (z. B. entfernte Termine) noch eine Neuplanung aus?
 */
export function startupCheck(state: AppState, clock: Clock): ActionResult {
  const pending = state.pendingReplan;
  const base: AppState = pending ? { ...state, pendingReplan: undefined } : state;
  const res = newDayCheck(base, clock);
  if (!pending) return res;
  if (!base.onboarded) return { state: res.state, notice: null };
  if (res.notice) {
    // Die Neuplanung des neuen Tages enthält die Umstellung schon.
    return { state: res.state, notice: { title: res.notice.title, lines: [pending, ...res.notice.lines] } };
  }
  return withReplan(res.state, pending, tomorrowOrStart(res.state, clock), clock);
}

export interface RatingInput {
  ertrag: number;
  verstaendnis: number;
  abdeckung: number;
  durationMin: number;
  notes: string;
}

function makeSession(subjectId: string, date: DateStr, r: RatingInput, clock: Clock, extra: Partial<Session> = {}): Session {
  return {
    id: newId('s'),
    date,
    subjectId,
    durationMin: Math.max(0, Math.round(r.durationMin)),
    ertrag: r.ertrag,
    verstaendnis: r.verstaendnis,
    abdeckung: r.abdeckung,
    notes: r.notes.trim(),
    createdAt: clock.iso,
    ...extra,
  };
}

export function rateBlock(state: AppState, blockId: string, r: RatingInput, clock: Clock): ActionResult {
  const block = state.blocks.find((b) => b.id === blockId);
  if (!block) return { state, notice: null };
  const existing = block.sessionId ? state.sessions.find((x) => x.id === block.sessionId) : undefined;
  let sessions: Session[];
  let sessionId: string;
  if (existing) {
    sessionId = existing.id;
    sessions = state.sessions.map((x) =>
      x.id === existing.id
        ? { ...x, ertrag: r.ertrag, verstaendnis: r.verstaendnis, abdeckung: r.abdeckung, durationMin: r.durationMin, notes: r.notes.trim() }
        : x,
    );
  } else {
    const sess = makeSession(block.subjectId, block.date, r, clock, { blockId });
    sessionId = sess.id;
    sessions = [...state.sessions, sess];
  }
  const blocks = state.blocks.map((b) => (b.id === blockId ? { ...b, status: 'erledigt' as const, sessionId } : b));
  const name = state.subjects.find((x) => x.id === block.subjectId)?.name ?? '';
  return withReplan({ ...state, sessions, blocks }, `Bewertung ${name}`, tomorrowOrStart(state, clock), clock);
}

/** Erledigt-Haken zurücknehmen: Session löschen, Block wieder offen (bzw. verpasst, wenn vergangen). */
export function unrateBlock(state: AppState, blockId: string, clock: Clock): ActionResult {
  const block = state.blocks.find((b) => b.id === blockId);
  if (!block) return { state, notice: null };
  const sessions = state.sessions.filter((x) => x.id !== block.sessionId);
  const status = block.date < clock.today ? ('verpasst' as const) : ('geplant' as const);
  const blocks = state.blocks.map((b) => (b.id === blockId ? { ...b, status, sessionId: undefined } : b));
  return withReplan({ ...state, sessions, blocks }, 'Haken entfernt', tomorrowOrStart(state, clock), clock);
}

/** Freie Session ohne geplanten Block (oder für einen Kurstag) ins Logbuch eintragen. */
export function logSession(
  state: AppState,
  subjectId: string,
  date: DateStr,
  r: RatingInput,
  clock: Clock,
  eventId?: string,
): ActionResult {
  const sess = makeSession(subjectId, date, r, clock, eventId ? { eventId } : {});
  const name = state.subjects.find((x) => x.id === subjectId)?.name ?? '';
  return withReplan({ ...state, sessions: [...state.sessions, sess] }, `Session ${name}`, tomorrowOrStart(state, clock), clock);
}

export function updateSession(state: AppState, id: string, r: RatingInput, clock: Clock): ActionResult {
  const sessions = state.sessions.map((x) =>
    x.id === id
      ? { ...x, ertrag: r.ertrag, verstaendnis: r.verstaendnis, abdeckung: r.abdeckung, durationMin: r.durationMin, notes: r.notes.trim() }
      : x,
  );
  return withReplan({ ...state, sessions }, 'Logbuch geändert', tomorrowOrStart(state, clock), clock);
}

export function deleteSession(state: AppState, id: string, clock: Clock): ActionResult {
  const sess = state.sessions.find((x) => x.id === id);
  const sessions = state.sessions.filter((x) => x.id !== id);
  const blocks = state.blocks.map((b) =>
    sess?.blockId && b.id === sess.blockId
      ? { ...b, status: b.date < clock.today ? ('verpasst' as const) : ('geplant' as const), sessionId: undefined }
      : b,
  );
  return withReplan({ ...state, sessions, blocks }, 'Logbuch-Eintrag gelöscht', tomorrowOrStart(state, clock), clock);
}

export function addFeedback(state: AppState, fb: Omit<Feedback, 'id' | 'date' | 'active'>, clock: Clock): ActionResult {
  const entry: Feedback = { ...fb, id: newId('f'), date: clock.today, active: true };
  const name = state.subjects.find((x) => x.id === fb.subjectId)?.name ?? '';
  const label = `${fb.level === 2 ? 'deutlich' : 'etwas'} ${fb.direction === 1 ? 'mehr' : 'weniger'} ${name}${fb.scope === 'woche' ? ' (diese Woche)' : ''}`;
  return withReplan({ ...state, feedback: [...state.feedback, entry] }, label, tomorrowOrStart(state, clock), clock);
}

export function removeFeedback(state: AppState, id: string, clock: Clock): ActionResult {
  const feedback = state.feedback.map((f) => (f.id === id ? { ...f, active: false } : f));
  return withReplan({ ...state, feedback }, 'Feedback zurückgenommen', tomorrowOrStart(state, clock), clock);
}

export function updateSettings(state: AppState, settings: Settings, clock: Clock): ActionResult {
  return withReplan({ ...state, settings }, 'Einstellungen geändert', tomorrowOrStart(state, clock), clock);
}

export function updateSubjects(state: AppState, subjects: Subject[], clock: Clock): ActionResult {
  return withReplan({ ...state, subjects }, 'Gewichte geändert', tomorrowOrStart(state, clock), clock);
}

export function updateExam(state: AppState, exam: Exam, clock: Clock): ActionResult {
  const exams = state.exams.map((e) => (e.subjectId === exam.subjectId ? exam : e));
  const name = state.subjects.find((x) => x.id === exam.subjectId)?.name ?? '';
  return withReplan({ ...state, exams }, `Prüfung ${name} → ${fmtDay(exam.date)}`, tomorrowOrStart(state, clock), clock);
}

export function addEvents(state: AppState, events: CalEvent[], clock: Clock, trigger = 'Termine importiert'): ActionResult {
  return withReplan({ ...state, events: [...state.events, ...events] }, trigger, tomorrowOrStart(state, clock), clock);
}

export function deleteEvent(state: AppState, id: string, clock: Clock): ActionResult {
  return withReplan({ ...state, events: state.events.filter((e) => e.id !== id) }, 'Termin gelöscht', tomorrowOrStart(state, clock), clock);
}

export function forceReplan(state: AppState, clock: Clock): ActionResult {
  return withReplan(state, 'Manuell neu berechnet', tomorrowOrStart(state, clock), clock);
}
