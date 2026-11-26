import { addDays, dateRange, diffDays, fmtDay, fmtTime, weekday } from '../domain/dates';
import type { AppState, Block, CalEvent, DateStr, Exam, Phase, Settings } from '../domain/types';
import { findSlot, type Interval, len, merge, pad, subtract } from './intervals';

export type DayKind = 'normal' | 'frei' | 'reise' | 'pruefung' | 'ausserhalb';

export interface DayBase {
  date: DateStr;
  phase: Phase;
  kind: DayKind;
  label: string;
  examSubjects: string[];
  window: Interval | null;
  /** noch verfügbare Lernminuten für Lern-/Wiederholungsblöcke (nach Nachbereitung) */
  capMin: number;
  lunch: Interval | null;
  nbBlocks: Block[];
  keptStudy: { subjectId: string; min: number }[];
  lernTermine: { subjectId: string; min: number; title: string }[];
  /** freie Intervalle für Lernblöcke */
  free: Interval[];
}

export function phaseOf(settings: Settings, date: DateStr): Phase {
  return date <= settings.lectureEnd ? 'vorlesungszeit' : 'lernphase';
}

export function nbMinutes(settings: Settings, subjectId: string): number {
  return settings.nbPerSubject[subjectId] ?? settings.nbDefaultMin;
}

function roundUp(min: number, step = 15): number {
  return Math.ceil(min / step) * step;
}

interface NbRequest {
  event: CalEvent;
  sameDay: boolean;
}

function nextExamAfter(exams: Exam[], date: DateStr): Exam | undefined {
  return exams.filter((e) => e.date > date).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
}

/**
 * Baut für jeden Tag die feste Grundlage: Lernfenster, Termine, Mittagspause und
 * Nachbereitungs-Blöcke. Was übrig bleibt (free/capMin), verteilt danach der Planer.
 */
export function buildDayBases(
  state: AppState,
  from: DateStr,
  to: DateStr,
  nowMin: number | null,
  kept: Block[],
): DayBase[] {
  const s = state.settings;
  const subjectName = (id: string) => state.subjects.find((x) => x.id === id)?.name ?? id;
  const keptEventIds = new Set(kept.filter((b) => b.sourceEventId).map((b) => b.sourceEventId!));

  // Nachbereitungs-Anfragen: gleicher Tag, wenn sie vor dem Abendlimit fertig wird, sonst nächster Tag.
  const nbDue = new Map<DateStr, NbRequest[]>();
  for (const ev of state.events) {
    if (!ev.nachbereitung || !ev.subjectId) continue;
    if (keptEventIds.has(ev.id)) continue;
    if (ev.date < addDays(from, -2) || ev.date > to) continue;
    const sameDay = ev.end + s.breakMin + nbMinutes(s, ev.subjectId) <= s.eveningLimit;
    const due = sameDay ? ev.date : addDays(ev.date, 1);
    if (due < from) continue;
    const list = nbDue.get(due) ?? [];
    list.push({ event: ev, sameDay });
    nbDue.set(due, list);
  }

  const bases: DayBase[] = [];
  let carry: NbRequest[] = [];

  for (const date of dateRange(from, to)) {
    const phase = phaseOf(s, date);
    const override = s.dayOverrides.find((o) => o.date === date);
    const examsToday = state.exams.filter((e) => e.date === date);
    const eventsToday = state.events.filter((e) => e.date === date);
    const keptToday = kept.filter((b) => b.date === date);
    const winDef = s.windows[phase][weekday(date)];

    let kind: DayKind = 'normal';
    let label = '';
    if (date < s.planStart) kind = 'ausserhalb';
    else if (override?.kind === 'frei') {
      kind = 'frei';
      label = override.label || 'Frei';
    } else if (examsToday.length > 0) {
      kind = 'pruefung';
      label = 'Prüfung ' + examsToday.map((e) => subjectName(e.subjectId)).join(', ');
    } else if (override?.kind === 'reise') {
      kind = 'reise';
      label = override.label || 'Reisetag';
    }

    let window: Interval | null = null;
    let cap = Infinity;
    if ((kind === 'normal' || kind === 'reise') && winDef) {
      window = { start: winDef.start, end: winDef.end };
      cap = winDef.maxMin ?? Infinity;
      if (kind === 'reise') cap = Math.min(cap, s.travelMin);
    } else if (kind === 'pruefung' && winDef) {
      const next = nextExamAfter(state.exams, date);
      if (next && diffDays(date, next.date) <= s.examDayFollowDays) {
        const examEnd = Math.max(...examsToday.map((e) => e.start + e.durationMin));
        window = { start: Math.max(winDef.start, roundUp(examEnd + s.examDayGapMin)), end: winDef.end };
        cap = s.examDayAfternoonMin;
      }
    }
    if (window && date === from && nowMin !== null) {
      window.start = Math.max(window.start, roundUp(nowMin));
    }
    if (window && window.end - window.start < s.minBlockMin) window = null;

    // Belegte Zeit: Termine und Prüfungen mit Pause davor/danach, bereits feste Blöcke.
    const busyEvents: Interval[] = [
      ...eventsToday.map((e) => pad(e, s.breakMin, s.breakMin)),
      ...examsToday.map((e) => pad({ start: e.start, end: e.start + e.durationMin }, 45, s.breakMin)),
      ...keptToday.map((b) => pad(b, s.breakMin, s.breakMin)),
    ];

    // Mittagspause: möglichst nach zwei Blöcken (10:00 -> 13:15), sonst in der nächsten passenden Lücke.
    let lunch: Interval | null = null;
    if (window && (kind === 'normal' || kind === 'reise') && s.lunchMin > 0) {
      const preferred = Math.min(
        s.lunchLatest,
        Math.max(s.lunchEarliest, winDef!.start + 2 * s.blockMin + s.breakMin),
      );
      const freeL = subtract({ start: window.start, end: window.end }, busyEvents);
      let best: number | null = null;
      for (const iv of freeL) {
        const lo = Math.max(iv.start, s.lunchEarliest);
        const hi = Math.min(iv.end - s.lunchMin, s.lunchLatest);
        if (hi < lo) continue;
        const cand = Math.min(hi, Math.max(lo, preferred));
        if (best === null || Math.abs(cand - preferred) < Math.abs(best - preferred)) best = cand;
      }
      // Nur einplanen, wenn danach noch Lernzeit im Fenster liegt.
      if (best !== null && best + s.lunchMin < window.end) lunch = { start: best, end: best + s.lunchMin };
    }

    // Nachbereitung platzieren.
    const requests = [...carry, ...(nbDue.get(date) ?? [])].sort((a, b) =>
      a.event.date === b.event.date ? a.event.start - b.event.start : a.event.date < b.event.date ? -1 : 1,
    );
    carry = [];
    const nbBlocks: Block[] = [];
    if (kind === 'ausserhalb' || kind === 'frei' || kind === 'pruefung') {
      // An freien Tagen keine Nachbereitung – auf den nächsten Tag schieben (max. 2 Tage nach dem Termin).
      for (const r of requests) if (diffDays(r.event.date, date) < 2) carry.push({ event: r.event, sameDay: false });
    } else {
      for (const r of requests) {
        const subj = r.event.subjectId!;
        const dur = nbMinutes(s, subj);
        const dayStart = window?.start ?? winDef?.start ?? 600;
        let earliest = r.sameDay && r.event.date === date ? r.event.end + s.breakMin : dayStart;
        if (date === from && nowMin !== null) earliest = Math.max(earliest, roundUp(nowMin));
        const busyNb = [...busyEvents, ...(lunch ? [lunch] : []), ...nbBlocks];
        const freeNb = subtract({ start: Math.min(dayStart, earliest), end: s.eveningLimit }, busyNb);
        const slot = findSlot(freeNb, dur, earliest, s.eveningLimit);
        if (slot) {
          const ev = r.event;
          const when = `${fmtTime(ev.start)}–${fmtTime(ev.end)}`;
          const reason =
            ev.date === date
              ? `Nachbereitung von „${ev.title}“ heute (${when}): Stoff des Tages durchgehen, solange er frisch ist.`
              : `Nachbereitung von „${ev.title}“ (${fmtDay(ev.date)}, ${when}). ` +
                (r.sameDay ? 'Am selben Tag war kein Platz mehr.' : 'Die Veranstaltung endet zu spät für denselben Abend.');
          nbBlocks.push({
            id: `nb_${ev.id}`,
            date,
            start: slot.start,
            end: slot.end,
            subjectId: subj,
            type: 'nachbereitung',
            role: 'nachbereitung',
            reason,
            status: 'geplant',
            sourceEventId: ev.id,
          });
        } else if (diffDays(r.event.date, date) < 2) {
          carry.push({ event: r.event, sameDay: false });
        }
      }
    }

    const nbMin = nbBlocks.reduce((a, b) => a + len(b), 0);
    const keptMin = keptToday.reduce((a, b) => a + len(b), 0);
    const capMin = window ? Math.max(0, cap - nbMin - keptMin) : 0;

    const busyAll = [
      ...busyEvents,
      ...(lunch ? [lunch] : []),
      ...nbBlocks.map((b) => pad(b, s.breakMin, s.breakMin)),
    ];
    const free = window ? subtract(window, busyAll) : [];

    bases.push({
      date,
      phase,
      kind,
      label,
      examSubjects: examsToday.map((e) => e.subjectId),
      window,
      capMin,
      lunch,
      nbBlocks,
      keptStudy: keptToday.map((b) => ({ subjectId: b.subjectId, min: len(b) })),
      lernTermine: eventsToday
        .filter((e) => e.kind === 'lerntermin' && e.subjectId && (e.studyMin ?? 0) > 0)
        .map((e) => ({ subjectId: e.subjectId!, min: e.studyMin!, title: e.title })),
      free,
    });
  }
  return bases;
}

/**
 * Teilt freie Intervalle in Lernblöcke (Standardlänge, Pause dazwischen).
 * `reserve` kurze Wiederholungsblöcke werden am Ende des Tages zurückgehalten.
 */
export function carve(
  freeIn: Interval[],
  capMin: number,
  s: Settings,
  reserve = 0,
): { main: Interval[]; reserved: Interval[] } {
  let free = merge(freeIn).map((i) => ({ ...i }));
  let cap = capMin;
  const reserved: Interval[] = [];

  if (reserve > 0 && Number.isFinite(capMin)) {
    // Bei begrenzter Tageszeit die Wiederholungen direkt an die Lernzeit anschließen,
    // nicht ans Ende des Fensters (sonst entsteht eine lange Lücke).
    const probe = carve(freeIn, capMin, s, 0).main;
    const lastEnd = probe.length ? probe[probe.length - 1].end : 0;
    free = free.map((i) => ({ start: i.start, end: Math.min(i.end, lastEnd) })).filter((i) => i.end > i.start);
  }

  for (let k = 0; k < reserve; k++) {
    let done = false;
    for (let i = free.length - 1; i >= 0 && !done; i--) {
      const iv = free[i];
      if (len(iv) < s.reviewMin || cap < s.reviewMin) continue;
      const rest = len(iv) - s.reviewMin - s.breakMin;
      let take = s.reviewMin;
      if (rest < s.minBlockMin) take = Math.min(len(iv), s.blockMin, cap); // Rest wäre zu kurz -> ganzer Abschnitt
      reserved.unshift({ start: iv.end - take, end: iv.end });
      cap -= take;
      iv.end = iv.end - take - s.breakMin;
      if (iv.end - iv.start <= 0) free.splice(i, 1);
      done = true;
    }
    if (!done) break;
  }

  const main: Interval[] = [];
  for (const iv of free) {
    let cur = iv.start;
    let lastInThis: Interval | null = null;
    while (cap > 0) {
      const avail = iv.end - cur;
      let l = Math.min(s.blockMin, avail, cap);
      if (l < s.minBlockMin) {
        // Rest an den vorigen Block anhängen, wenn er dadurch nicht zu lang wird.
        if (lastInThis) {
          const ext = Math.min(avail + s.breakMin, s.maxBlockMin - len(lastInThis), cap);
          if (ext > 0) {
            lastInThis.end += ext;
            cap -= ext;
          }
        }
        break;
      }
      const remainder = avail - l - s.breakMin;
      if (remainder < s.minBlockMin && avail <= s.maxBlockMin && cap >= avail) l = avail;
      const blk = { start: cur, end: cur + l };
      main.push(blk);
      lastInThis = blk;
      cap -= l;
      cur += l + s.breakMin;
      if (cur >= iv.end) break;
    }
  }
  return { main, reserved };
}
