import ICAL from 'ical.js';
import { localDateStr, localMinutes } from '../domain/dates';
import type { DateStr, EventKind } from '../domain/types';

export type IcsKind = EventKind | 'pruefung';

export interface IcsCandidate {
  key: string;
  title: string;
  date: DateStr;
  start: number;
  end: number;
  allDay: boolean;
  subjectId: string | null;
  kind: IcsKind;
}

const SUBJECT_KEYWORDS: [string, string[]][] = [
  ['fibu', ['buchhaltung', 'fibu', 'rechnungswesen']],
  ['vwl', ['mikroökonomik', 'mikrooekonomik', 'mikro', 'vwl', 'volkswirtschaft']],
  ['mathe', ['mathematik', 'mathe', 'statistik']],
  ['politik', ['politik']],
  ['recht', ['privatrecht', 'rechtswissenschaft', 'recht']],
  ['bwl', ['managementlehre', 'betriebswirtschaft', 'bwl', 'management']],
  ['soziologie', ['soziologie', 'technologie, wissen', 'technologie wissen', 'kuso', 'gesellschaft']],
];

export function guessSubject(title: string): string | null {
  const t = title.toLowerCase();
  if (t.includes('spanisch') || t.includes('spanish')) return null;
  for (const [id, words] of SUBJECT_KEYWORDS) if (words.some((w) => t.includes(w))) return id;
  return null;
}

export function guessKind(title: string, subjectId: string | null): IcsKind {
  const t = title.toLowerCase();
  if (/(prüfung|pruefung|klausur|exam|mündlich|muendlich)/.test(t)) return 'pruefung';
  if (/(übung|uebung|exercise|tutorium|tutorial)/.test(t)) return 'uebung';
  return subjectId ? 'vorlesung' : 'sonstiges';
}

function toLocal(t: ICAL.Time): { date: DateStr; min: number } {
  if (t.isDate) {
    const date = `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
    return { date, min: 0 };
  }
  const js = t.toJSDate();
  return { date: localDateStr(js), min: localMinutes(js) };
}

/** Liest eine ICS-Datei und liefert alle Termine (Serien ausgeklappt) zwischen from und to. */
export function parseIcs(text: string, from: DateStr, to: DateStr): IcsCandidate[] {
  const comp = new ICAL.Component(ICAL.parse(text));
  for (const tz of comp.getAllSubcomponents('vtimezone')) {
    try {
      ICAL.TimezoneService.register(tz);
    } catch {
      /* unbekannte Zeitzone: dann gilt die lokale Zeit */
    }
  }
  const out: IcsCandidate[] = [];
  const add = (summary: string, startT: ICAL.Time, endT: ICAL.Time | null) => {
    const s = toLocal(startT);
    const e = endT ? toLocal(endT) : { date: s.date, min: s.min + 60 };
    const allDay = startT.isDate;
    if (s.date < from || s.date > to) return;
    const end = allDay ? 24 * 60 : e.date > s.date ? 24 * 60 : Math.max(e.min, s.min + 15);
    const title = summary.trim() || 'Termin';
    const subjectId = guessSubject(title);
    out.push({
      key: `${title}|${s.date}|${s.min}`,
      title,
      date: s.date,
      start: allDay ? 0 : s.min,
      end,
      allDay,
      subjectId,
      kind: guessKind(title, subjectId),
    });
  };

  for (const vevent of comp.getAllSubcomponents('vevent')) {
    const ev = new ICAL.Event(vevent);
    if (vevent.getFirstPropertyValue('recurrence-id')) continue; // Ausnahmen werden über die Serie abgedeckt
    if (ev.isRecurring()) {
      const it = ev.iterator();
      let next: ICAL.Time | null;
      let guard = 0;
      while ((next = it.next()) && guard++ < 1000) {
        const det = ev.getOccurrenceDetails(next);
        const d = toLocal(det.startDate).date;
        if (d > to) break;
        add(det.item.summary || ev.summary, det.startDate, det.endDate);
      }
    } else {
      add(ev.summary ?? '', ev.startDate, ev.endDate ?? null);
    }
  }
  const seen = new Set<string>();
  return out
    .filter((c) => (seen.has(c.key) ? false : (seen.add(c.key), true)))
    .sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1));
}
