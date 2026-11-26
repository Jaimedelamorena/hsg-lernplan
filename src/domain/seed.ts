import type { AppState, CalEvent, Exam, Settings, Subject } from './types';

const t = (h: number, m = 0) => h * 60 + m;

export const SEED_SUBJECTS: Subject[] = [
  // Farben: validierte, farbenblind-taugliche Reihenfolge (hell); dunkle Varianten in styles.css.
  { id: 'vwl', name: 'VWL', course: 'VWL A: Mikroökonomik I', prio: 1, weight: 1.0, effortHours: 70, color: '#2a78d6' },
  { id: 'mathe', name: 'Mathe', course: 'Mathematik mit Statistik A', prio: 2, weight: 0.9, effortHours: 63, color: '#eb6834' },
  { id: 'recht', name: 'Recht', course: 'Einführung ins Privatrecht', prio: 3, weight: 0.8, effortHours: 56, color: '#1baf7a' },
  { id: 'bwl', name: 'BWL', course: 'Einführung in die Managementlehre', prio: 4, weight: 0.7, effortHours: 49, color: '#eda100' },
  { id: 'politik', name: 'Politik', course: 'Politikwissenschaft A', prio: 5, weight: 0.55, effortHours: 39, color: '#e87ba4' },
  { id: 'fibu', name: 'FiBu', course: 'Grundlagen der Finanzbuchhaltung', prio: 6, weight: 0.45, effortHours: 32, color: '#008300' },
  { id: 'soziologie', name: 'Soziologie', course: 'Technologie, Wissen und Gesellschaft', prio: 7, weight: 0.35, effortHours: 25, color: '#6250d6' },
];

export const SEED_EXAMS: Exam[] = [
  { subjectId: 'fibu', title: 'Buchhaltungsprüfung', date: '2027-01-15', start: t(9, 15), durationMin: 180, tentative: false },
  { subjectId: 'recht', title: 'Rechtswissenschaft I A', date: '2027-01-20', start: t(9, 15), durationMin: 180, tentative: false },
  { subjectId: 'bwl', title: 'Betriebswirtschaftslehre A', date: '2027-01-26', start: t(9, 15), durationMin: 180, tentative: false },
  { subjectId: 'vwl', title: 'Volkswirtschaftslehre A', date: '2027-01-28', start: t(9, 15), durationMin: 180, tentative: false },
  { subjectId: 'mathe', title: 'Mathematik mit Statistik A', date: '2027-02-02', start: t(9, 15), durationMin: 120, tentative: false },
  { subjectId: 'politik', title: 'Politikwissenschaft A', date: '2027-02-04', start: t(9, 15), durationMin: 120, tentative: false },
  // Zeitraum 08.–13.02.2027, genauer Termin folgt – bis dahin wird vorsichtig mit dem frühesten Tag geplant.
  { subjectId: 'soziologie', title: 'KuSo B mündlich', date: '2027-02-08', start: t(9, 15), durationMin: 30, tentative: true },
];

type Row = [date: string, start: number, end: number, subjectId: string | null, kind: 'vorlesung' | 'uebung', title: string];

const LECTURES: Row[] = [
  ['2026-11-30', t(16, 15), t(18), 'politik', 'vorlesung', 'Politikwissenschaft A'],
  ['2026-12-01', t(8, 15), t(10), 'recht', 'vorlesung', 'Einführung ins Privatrecht'],
  ['2026-12-01', t(10, 15), t(12), 'mathe', 'vorlesung', 'Mathematik mit Statistik A'],
  ['2026-12-01', t(18, 15), t(21), 'fibu', 'vorlesung', 'Grundlagen der Finanzbuchhaltung'],
  ['2026-12-02', t(10, 15), t(12), 'soziologie', 'vorlesung', 'Technologie, Wissen und Gesellschaft'],
  ['2026-12-02', t(12, 15), t(14), 'bwl', 'vorlesung', 'Einführung in die Managementlehre'],
  ['2026-12-03', t(8, 15), t(12), null, 'vorlesung', 'Spanisch B1'],
  ['2026-12-03', t(12, 15), t(14), 'mathe', 'uebung', 'Mathe-Übung'],
  ['2026-12-03', t(16, 15), t(18), 'vwl', 'vorlesung', 'VWL A: Mikroökonomik I'],
  ['2026-12-04', t(8, 15), t(10), 'bwl', 'uebung', 'BWL-Übung'],
  ['2026-12-04', t(10, 15), t(12), 'vwl', 'uebung', 'VWL-Übung'],
  ['2026-12-04', t(14, 15), t(16), 'vwl', 'uebung', 'VWL-Übung'],
  ['2026-12-07', t(16, 15), t(18), 'politik', 'vorlesung', 'Politikwissenschaft A'],
  ['2026-12-08', t(10, 15), t(12), 'mathe', 'vorlesung', 'Mathematik mit Statistik A'],
  ['2026-12-08', t(18, 15), t(21), 'fibu', 'vorlesung', 'Grundlagen der Finanzbuchhaltung'],
  ['2026-12-09', t(10, 15), t(12), 'soziologie', 'vorlesung', 'Technologie, Wissen und Gesellschaft'],
  ['2026-12-09', t(12, 15), t(14), 'bwl', 'uebung', 'BWL-Übung'],
  ['2026-12-10', t(8, 15), t(12), null, 'vorlesung', 'Spanisch B1'],
  ['2026-12-10', t(16, 15), t(18), 'vwl', 'vorlesung', 'VWL A: Mikroökonomik I'],
  ['2026-12-11', t(10, 15), t(12), 'recht', 'uebung', 'Recht-Übung'],
  ['2026-12-14', t(10, 15), t(12), 'recht', 'uebung', 'Recht-Übung'],
  ['2026-12-14', t(16, 15), t(18), 'politik', 'vorlesung', 'Politikwissenschaft A'],
  ['2026-12-15', t(8, 15), t(10), 'recht', 'vorlesung', 'Einführung ins Privatrecht'],
  ['2026-12-15', t(10, 15), t(12), 'mathe', 'vorlesung', 'Mathematik mit Statistik A'],
  ['2026-12-16', t(10, 15), t(12), 'soziologie', 'vorlesung', 'Technologie, Wissen und Gesellschaft'],
  ['2026-12-16', t(12, 15), t(14), 'bwl', 'vorlesung', 'Einführung in die Managementlehre'],
  ['2026-12-17', t(8, 15), t(12), null, 'vorlesung', 'Spanisch B1'],
  ['2026-12-17', t(12, 15), t(14), 'mathe', 'uebung', 'Mathe-Übung'],
  ['2026-12-17', t(16, 15), t(18), 'vwl', 'vorlesung', 'VWL A: Mikroökonomik I'],
  ['2026-12-18', t(8, 15), t(10), 'bwl', 'uebung', 'BWL-Übung'],
  ['2026-12-18', t(10, 15), t(12), 'vwl', 'uebung', 'VWL-Übung'],
];

export function seedEvents(): CalEvent[] {
  const events: CalEvent[] = LECTURES.map(([date, start, end, subjectId, kind, title], i) => ({
    id: `seed-${i + 1}`,
    title,
    date,
    start,
    end,
    subjectId,
    kind,
    source: 'seed',
    nachbereitung: subjectId !== null,
  }));
  // Ganztägiger Termin im Kalender: blockiert, zählt als Recht-Lernzeit.
  events.push({
    id: 'seed-privatrecht-0701',
    title: 'Einführung ins Privatrecht (ganztägig)',
    date: '2027-01-07',
    start: t(8, 15),
    end: t(17),
    subjectId: 'recht',
    kind: 'lerntermin',
    source: 'seed',
    nachbereitung: false,
    studyMin: 420,
  });
  return events;
}

const weekdayWindow = { start: t(10), end: t(17), maxMin: null };

export function defaultSettings(): Settings {
  return {
    planStart: '2026-11-30',
    lectureEnd: '2026-12-18',
    windows: {
      vorlesungszeit: [
        weekdayWindow, weekdayWindow, weekdayWindow, weekdayWindow, weekdayWindow,
        { start: t(10), end: t(17), maxMin: 240 },
        null,
      ],
      lernphase: [
        weekdayWindow, weekdayWindow, weekdayWindow, weekdayWindow, weekdayWindow,
        { start: t(10), end: t(17), maxMin: 360 },
        { start: t(10), end: t(17), maxMin: 240 },
      ],
    },
    dayOverrides: [
      { date: '2026-12-24', kind: 'frei', label: 'Heiligabend' },
      { date: '2026-12-25', kind: 'frei', label: 'Weihnachten' },
      { date: '2026-12-26', kind: 'frei', label: 'Stephanstag' },
      { date: '2026-12-31', kind: 'frei', label: 'Silvester' },
      { date: '2027-01-01', kind: 'frei', label: 'Neujahr' },
    ],
    travelMin: 120,
    blockMin: 90,
    maxBlockMin: 120,
    minBlockMin: 45,
    breakMin: 15,
    lunchMin: 45,
    lunchEarliest: t(12),
    lunchLatest: t(14, 15),
    reviewMin: 45,
    nbDefaultMin: 30,
    nbPerSubject: { fibu: 45 },
    eveningLimit: t(19, 30),
    examDayFollowDays: 2,
    examDayAfternoonMin: 180,
    examDayGapMin: 105,
    finalDays: 3,
    finalShare: 0.7,
    maxGapDays: 4,
    maxMainSubjects: 2,
    maxSubjectsPerDay: 3,
    maxBlocksPerSubject: 3,
    halfLifeDays: 7,
    mixVerstaendnis: 0.5,
    targetReadiness: 0.9,
    urgencyStrength: 2.5,
    urgencyDays: 8,
  };
}

export function createSeedState(): AppState {
  return {
    version: 1,
    onboarded: false,
    subjects: SEED_SUBJECTS.map((s) => ({ ...s })),
    exams: SEED_EXAMS.map((e) => ({ ...e })),
    events: seedEvents(),
    blocks: [],
    sessions: [],
    feedback: [],
    initial: {},
    settings: defaultSettings(),
    lastOpenDate: null,
    changeLog: [],
    planMeta: null,
  };
}
