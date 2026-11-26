import { describe, expect, it } from 'vitest';
import { guessKind, guessSubject, parseIcs } from './ics';

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//HSG//DE
BEGIN:VTIMEZONE
TZID:Europe/Zurich
BEGIN:STANDARD
DTSTART:19701025T030000
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:19700329T020000
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
UID:1
SUMMARY:Mathematik mit Statistik A - Übung
DTSTART;TZID=Europe/Zurich:20261203T121500
DTEND;TZID=Europe/Zurich:20261203T140000
RRULE:FREQ=WEEKLY;COUNT=3
END:VEVENT
BEGIN:VEVENT
UID:2
SUMMARY:KuSo B mündliche Prüfung
DTSTART;TZID=Europe/Zurich:20270210T101500
DTEND;TZID=Europe/Zurich:20270210T104500
END:VEVENT
BEGIN:VEVENT
UID:3
SUMMARY:Spanisch B1
DTSTART;TZID=Europe/Zurich:20261210T081500
DTEND;TZID=Europe/Zurich:20261210T120000
END:VEVENT
END:VCALENDAR`;

describe('ICS-Import', () => {
  it('erkennt Fach und Art aus dem Titel', () => {
    expect(guessSubject('VWL A: Mikroökonomik I')).toBe('vwl');
    expect(guessSubject('Grundlagen der Finanzbuchhaltung')).toBe('fibu');
    expect(guessSubject('Einführung in die Managementlehre')).toBe('bwl');
    expect(guessSubject('Rechtswissenschaft I A')).toBe('recht');
    expect(guessSubject('Politikwissenschaft A')).toBe('politik');
    expect(guessSubject('Spanisch B1')).toBeNull();
    expect(guessKind('Recht-Übung', 'recht')).toBe('uebung');
    expect(guessKind('Buchhaltungsprüfung', 'fibu')).toBe('pruefung');
  });

  it('klappt Serien aus und rechnet Zeitzonen in lokale Zeit', () => {
    const list = parseIcs(ICS, '2026-11-30', '2027-02-13');
    const mathe = list.filter((c) => c.subjectId === 'mathe');
    expect(mathe.map((c) => c.date)).toEqual(['2026-12-03', '2026-12-10', '2026-12-17']);
    // Test läuft mit der Zeitzone des Rechners; in Mitteleuropa: 12:15–14:00
    if (new Date('2026-12-03T12:00:00Z').getTimezoneOffset() === -60) {
      expect(mathe[0].start).toBe(12 * 60 + 15);
      expect(mathe[0].end).toBe(14 * 60);
    }
    expect(mathe[0].kind).toBe('uebung');
    const exam = list.find((c) => c.kind === 'pruefung')!;
    expect(exam.subjectId).toBe('soziologie');
    expect(exam.date).toBe('2027-02-10');
    expect(list.find((c) => c.title === 'Spanisch B1')!.subjectId).toBeNull();
  });

  it('ignoriert Termine außerhalb des Zeitraums', () => {
    expect(parseIcs(ICS, '2027-01-01', '2027-01-31')).toHaveLength(0);
  });
});
