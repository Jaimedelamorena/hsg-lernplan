import type { DateStr } from './types';

// Rechnen mit Kalendertagen über UTC, damit Sommer-/Winterzeit keine Rolle spielt.

function toUtc(d: DateStr): number {
  const [y, m, day] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, day);
}

function fromUtc(ms: number): DateStr {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(d: DateStr, n: number): DateStr {
  return fromUtc(toUtc(d) + n * 86400000);
}

/** b − a in Tagen */
export function diffDays(a: DateStr, b: DateStr): number {
  return Math.round((toUtc(b) - toUtc(a)) / 86400000);
}

/** 0 = Montag … 6 = Sonntag */
export function weekday(d: DateStr): number {
  const js = new Date(toUtc(d)).getUTCDay();
  return (js + 6) % 7;
}

export function mondayOf(d: DateStr): DateStr {
  return addDays(d, -weekday(d));
}

export function dateRange(from: DateStr, to: DateStr): DateStr[] {
  const out: DateStr[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function localDateStr(now: Date): DateStr {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function localMinutes(now: Date): number {
  return now.getHours() * 60 + now.getMinutes();
}

export const WEEKDAY_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const WEEKDAY_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const MONTH_LONG = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
];

/** "Mo 30.11." */
export function fmtDay(d: DateStr): string {
  const [, m, day] = d.split('-');
  return `${WEEKDAY_SHORT[weekday(d)]} ${day}.${m}.`;
}

/** "Montag, 30. November 2026" */
export function fmtDayLong(d: DateStr): string {
  const [y, m, day] = d.split('-').map(Number);
  return `${WEEKDAY_LONG[weekday(d)]}, ${day}. ${MONTH_LONG[m - 1]} ${y}`;
}

/** "30.11." */
export function fmtShort(d: DateStr): string {
  const [, m, day] = d.split('-');
  return `${day}.${m}.`;
}

export function fmtTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseTime(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** 90 -> "1,5 h", 45 -> "45 min" */
export function fmtDuration(min: number): string {
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.round((min / 60) * 10) / 10;
  return `${String(h).replace('.', ',')} h`;
}

/** Stunden mit einer Nachkommastelle, z. B. "12,5" */
export function fmtHours(min: number): string {
  const h = Math.round((min / 60) * 10) / 10;
  return String(h).replace('.', ',');
}
