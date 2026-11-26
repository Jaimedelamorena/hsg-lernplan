// Datenmodell der Lernplan-App. Datumswerte sind lokale Kalendertage im Format
// 'YYYY-MM-DD', Uhrzeiten sind Minuten seit Mitternacht (600 = 10:00).

export type DateStr = string;

export interface Subject {
  id: string;
  name: string; // Kurzname für die Oberfläche, z. B. "VWL"
  course: string; // voller Kursname
  prio: number; // 1 = höchste Priorität
  weight: number; // Grundgewicht für die Planung
  effortHours: number; // geschätzte Lernstunden von 0 % bis 100 % Vorbereitung
  color: string;
}

export interface Exam {
  subjectId: string;
  title: string;
  date: DateStr;
  start: number;
  durationMin: number;
  tentative: boolean; // genauer Termin steht noch nicht fest
}

export type EventKind = 'vorlesung' | 'uebung' | 'lerntermin' | 'sonstiges';

export interface CalEvent {
  id: string;
  title: string;
  date: DateStr;
  start: number;
  end: number;
  subjectId: string | null; // null = belegte Zeit ohne Lernfach (z. B. Spanisch)
  kind: EventKind;
  source: 'seed' | 'ics' | 'manuell';
  nachbereitung: boolean; // erzeugt einen Nachbereitungs-Block
  studyMin?: number; // zählt als Lernzeit für das Fach (z. B. ganztägiger Kurs)
}

export type BlockType = 'nachbereitung' | 'lernen' | 'aufgaben' | 'altklausur' | 'wiederholung';
export type BlockStatus = 'geplant' | 'erledigt' | 'verpasst';
export type BlockRole = 'nachbereitung' | 'haupt' | 'luecke' | 'endspurt' | 'reise';

export interface Block {
  id: string;
  date: DateStr;
  start: number;
  end: number;
  subjectId: string;
  type: BlockType;
  role: BlockRole;
  reason: string;
  status: BlockStatus;
  sourceEventId?: string;
  sessionId?: string;
}

export interface Session {
  id: string;
  date: DateStr;
  subjectId: string;
  blockId?: string;
  eventId?: string;
  durationMin: number;
  ertrag: number; // Wie viel habe ich gelernt? 0–10
  verstaendnis: number; // Wie gut kann ich das jetzt? 0–10
  abdeckung: number; // Wie viel vom Fach ist durchgearbeitet? 0–10
  notes: string;
  createdAt: string; // ISO-Zeitstempel
}

export interface Feedback {
  id: string;
  subjectId: string;
  direction: 1 | -1; // mehr / weniger
  level: 1 | 2; // etwas / deutlich
  scope: 'woche' | 'dauerhaft';
  date: DateStr; // Tag, an dem das Feedback gegeben wurde
  reason: string;
  active: boolean;
}

export interface InitialAssessment {
  abdeckung: number;
  verstaendnis: number;
  date: DateStr;
}

export interface DayWindow {
  start: number;
  end: number;
  maxMin: number | null; // Obergrenze Lernminuten an diesem Tag
}

export type Phase = 'vorlesungszeit' | 'lernphase';

export interface DayOverride {
  date: DateStr;
  kind: 'frei' | 'reise';
  label: string;
}

export interface Settings {
  planStart: DateStr;
  lectureEnd: DateStr; // letzter Tag der Vorlesungszeit
  /** Lernfenster je Phase und Wochentag (0 = Montag … 6 = Sonntag); null = frei */
  windows: Record<Phase, (DayWindow | null)[]>;
  dayOverrides: DayOverride[];
  travelMin: number; // Lernminuten an Reisetagen
  blockMin: number;
  maxBlockMin: number;
  minBlockMin: number;
  breakMin: number;
  lunchMin: number;
  lunchEarliest: number;
  lunchLatest: number; // spätester Beginn der Mittagspause
  reviewMin: number; // Länge eines Wiederholungsblocks (Lückenregel)
  nbDefaultMin: number;
  nbPerSubject: Record<string, number>;
  eveningLimit: number; // Nachbereitung darf bis hierhin dauern
  examDayFollowDays: number; // nächste Prüfung höchstens so viele Tage später -> Nachmittag lernen
  examDayAfternoonMin: number;
  examDayGapMin: number; // Abstand zwischen Prüfungsende und erstem Block
  finalDays: number; // Endspurt-Tage vor einer Prüfung
  finalShare: number; // Mindestanteil des Endspurt-Fachs
  maxGapDays: number; // höchstens so viele Tage am Stück ohne Lernzeit
  maxMainSubjects: number; // Hauptfächer pro Tag (ohne Wiederholung/Nachbereitung)
  maxSubjectsPerDay: number; // inkl. Wiederholungsblöcke
  maxBlocksPerSubject: number;
  halfLifeDays: number; // Halbwertszeit für die Gewichtung älterer Bewertungen
  mixVerstaendnis: number; // Anteil Verständnis am Vorbereitungsstand (Rest: Abdeckung)
  targetReadiness: number; // Zielstand am Prüfungstag
  urgencyStrength: number;
  urgencyDays: number;
}

export interface ChangeEntry {
  at: string; // ISO-Zeitstempel
  trigger: string;
  lines: string[];
}

export interface PlanMeta {
  computedAt: string;
  from: DateStr;
  startReadiness: Record<string, number>;
  targets: Record<string, number>;
  projectedAtExam: Record<string, number>;
  /** Vorzieh-Faktor je Fach (damit es bis zur Prüfung fertig wird) */
  boosts: Record<string, number>;
  /** Bremse je Fach (Prioritätsregel) */
  guards?: Record<string, number>;
  warnings: string[];
}

export interface AppState {
  version: 1;
  onboarded: boolean;
  subjects: Subject[];
  exams: Exam[];
  events: CalEvent[];
  blocks: Block[];
  sessions: Session[];
  feedback: Feedback[];
  initial: Record<string, InitialAssessment>;
  settings: Settings;
  lastOpenDate: DateStr | null;
  changeLog: ChangeEntry[];
  planMeta: PlanMeta | null;
  /** bereits angewendete Daten-Umstellungen (siehe store/storage.ts) */
  appliedMigrations?: string[];
  /** nach einer Umstellung beim nächsten Start neu planen; Text = Anlass */
  pendingReplan?: string;
}

export const BLOCK_TYPE_LABEL: Record<BlockType, string> = {
  nachbereitung: 'Nachbereitung',
  lernen: 'Lernen',
  aufgaben: 'Aufgaben',
  altklausur: 'Altklausur',
  wiederholung: 'Wiederholung',
};

export const EVENT_KIND_LABEL: Record<EventKind, string> = {
  vorlesung: 'Vorlesung',
  uebung: 'Übung',
  lerntermin: 'Kurstag',
  sonstiges: 'Termin',
};
