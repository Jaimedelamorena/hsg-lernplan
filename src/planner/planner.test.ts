import { describe, expect, it } from 'vitest';
import { addDays, dateRange, diffDays } from '../domain/dates';
import type { AppState, Block, DateStr, Session } from '../domain/types';
import { addFeedback, logSession, newDayCheck, rateBlock, updateExam } from '../store/actions';
import { diffText, planDiff } from './diff';
import { len, overlaps } from './intervals';
import { endspurtMap, feedbackFactor } from './planner';
import { readinessOf } from './readiness';
import { clockAt, minutesBy, onboardedState } from './testkit';

const PLAN_START = '2026-11-30';

function examDate(s: AppState, id: string): DateStr {
  return s.exams.find((e) => e.subjectId === id)!.date;
}

/** Alle Lerntage eines Fachs (Blöcke außer verpassten + Kurstage). */
function studyDates(s: AppState, id: string): Set<DateStr> {
  const set = new Set<DateStr>();
  s.blocks.filter((b) => b.subjectId === id && b.status !== 'verpasst').forEach((b) => set.add(b.date));
  s.events.filter((e) => e.subjectId === id && e.studyMin).forEach((e) => set.add(e.date));
  return set;
}

/**
 * Längste Lücke ohne Lernzeit. Lücken, die einen freien Tag (z. B. Weihnachten) enthalten,
 * zählen einen Tag weniger: „ca. 4 Tage“ – über Feiertage sind 5 Tage erlaubt.
 */
function maxIdleDays(s: AppState, id: string, from: DateStr): number {
  const dates = studyDates(s, id);
  const free = new Set(s.settings.dayOverrides.filter((o) => o.kind === 'frei').map((o) => o.date));
  let idle = 0;
  let hasFree = false;
  let worst = 0;
  for (const d of dateRange(from, addDays(examDate(s, id), -1))) {
    if (dates.has(d)) {
      idle = 0;
      hasFree = false;
    } else {
      idle += 1;
      if (free.has(d)) hasFree = true;
      worst = Math.max(worst, hasFree ? idle - 1 : idle);
    }
  }
  return worst;
}

/** Blöcke vor `until` als erledigt markieren und passende Sessions anlegen (ohne Neuplanung). */
function completeBefore(s: AppState, until: DateStr, rate: (b: Block) => Partial<Session> = () => ({})): AppState {
  const sessions: Session[] = [...s.sessions];
  const blocks = s.blocks.map((b) => {
    if (b.date >= until || b.status !== 'geplant') return b;
    const sess: Session = {
      id: `test_${b.id}`,
      date: b.date,
      subjectId: b.subjectId,
      blockId: b.id,
      durationMin: len(b),
      ertrag: 7,
      verstaendnis: 4,
      abdeckung: 4,
      notes: '',
      createdAt: `${b.date}T20:00:00.000Z`,
      ...rate(b),
    };
    sessions.push(sess);
    return { ...b, status: 'erledigt' as const, sessionId: sess.id };
  });
  return { ...s, blocks, sessions };
}

describe('Startplan 30.11.2026 – 08.02.2027 (Invarianten)', () => {
  const s = onboardedState();
  const planned = s.blocks;

  it('plant nichts vor dem 30.11.2026', () => {
    expect(planned.length).toBeGreaterThan(100);
    expect(planned.every((b) => b.date >= PLAN_START)).toBe(true);
  });

  it('legt keine Blöcke auf Vorlesungen, Spanisch, Prüfungen oder andere Blöcke', () => {
    for (const b of planned) {
      for (const ev of s.events.filter((e) => e.date === b.date)) expect(overlaps(b, ev), `${b.id} vs ${ev.title}`).toBe(false);
      for (const ex of s.exams.filter((e) => e.date === b.date))
        expect(overlaps(b, { start: ex.start, end: ex.start + ex.durationMin })).toBe(false);
    }
    for (const d of new Set(planned.map((b) => b.date))) {
      const day = planned.filter((b) => b.date === d);
      for (let i = 0; i < day.length; i++)
        for (let j = i + 1; j < day.length; j++) expect(overlaps(day[i], day[j]), `${day[i].id} / ${day[j].id}`).toBe(false);
    }
  });

  it('hält das Lernfenster ein (Nachbereitung abends bis 19:30)', () => {
    for (const b of planned) {
      if (b.type === 'nachbereitung') expect(b.end).toBeLessThanOrEqual(s.settings.eveningLimit);
      else {
        expect(b.start).toBeGreaterThanOrEqual(10 * 60);
        expect(b.end).toBeLessThanOrEqual(17 * 60);
      }
    }
  });

  it('plant an freien Tagen nichts', () => {
    for (const o of s.settings.dayOverrides.filter((x) => x.kind === 'frei'))
      expect(planned.filter((b) => b.date === o.date)).toHaveLength(0);
  });

  it('erzeugt für jede Vorlesung/Übung genau eine Nachbereitung am selben Tag', () => {
    const withNb = s.events.filter((e) => e.nachbereitung && e.subjectId);
    expect(withNb.length).toBe(21);
    for (const ev of withNb) {
      const nb = planned.filter((b) => b.sourceEventId === ev.id);
      expect(nb, ev.title + ' ' + ev.date).toHaveLength(1);
      expect(nb[0].subjectId).toBe(ev.subjectId);
      expect(nb[0].date).toBe(ev.date);
      expect(nb[0].start).toBeGreaterThanOrEqual(ev.end);
    }
  });

  it('enthält keine Mathe-Termine, keine FiBu-Vorlesungen und kein Spanisch', () => {
    expect(s.events.some((e) => e.subjectId === 'mathe')).toBe(false);
    expect(s.events.some((e) => e.subjectId === 'fibu')).toBe(false);
    expect(s.events.some((e) => e.title.startsWith('Spanisch'))).toBe(false);
  });

  it('legt die Nachbereitung einer Abendveranstaltung auf den nächsten Tag', () => {
    const st = onboardedState(2, 3, '2026-11-26', (x) =>
      x.events.push({
        id: 'abend', title: 'Abendvorlesung', date: '2026-12-08', start: 18 * 60 + 15, end: 21 * 60,
        subjectId: 'bwl', kind: 'vorlesung', source: 'manuell', nachbereitung: true,
      }),
    );
    const nb = st.blocks.filter((b) => b.sourceEventId === 'abend');
    expect(nb).toHaveLength(1);
    expect(nb[0].date).toBe('2026-12-09');
  });

  it('plant kein Fach am oder nach seinem Prüfungstag', () => {
    for (const b of planned) expect(b.date < examDate(s, b.subjectId), `${b.subjectId} am ${b.date}`).toBe(true);
  });

  it('lässt kein Fach länger als 4 Tage ganz ohne Lernzeit', () => {
    for (const x of s.subjects) expect(maxIdleDays(s, x.id, PLAN_START), x.name).toBeLessThanOrEqual(4);
  });

  it('gibt im Endspurt dem Prüfungsfach mindestens 70 % der Lernzeit', () => {
    const map = endspurtMap(s.exams, s.settings);
    for (const [d, id] of map) {
      const day = planned.filter((b) => b.date === d && b.type !== 'nachbereitung');
      if (day.length === 0) continue;
      const total = day.reduce((a, b) => a + len(b), 0);
      const own = day.filter((b) => b.subjectId === id).reduce((a, b) => a + len(b), 0);
      expect(own / total, `${id} am ${d}`).toBeGreaterThanOrEqual(0.7);
    }
    // Die letzten Tage vor jeder Prüfung sind tatsächlich Endspurt-Tage dieses Fachs.
    expect(map.get('2027-01-14')).toBe('fibu');
    expect(map.get('2027-01-19')).toBe('recht');
    expect(map.get('2027-01-27')).toBe('vwl');
    expect(map.get('2027-01-26')).toBe('vwl'); // Nachmittag nach der BWL-Prüfung
    expect(map.get('2027-01-25')).toBe('bwl');
    expect(map.get('2027-02-03')).toBe('politik');
  });

  it('plant höchstens 3 Fächer pro Tag (Nachbereitung ausgenommen) und höchstens 2 Hauptfächer', () => {
    for (const d of new Set(planned.map((b) => b.date))) {
      const day = planned.filter((b) => b.date === d && b.type !== 'nachbereitung');
      expect(new Set(day.map((b) => b.subjectId)).size, d).toBeLessThanOrEqual(3);
      expect(new Set(day.filter((b) => b.role === 'haupt').map((b) => b.subjectId)).size, d).toBeLessThanOrEqual(2);
    }
  });

  it('hält die Prioritäten bei gleichem Stand ein', () => {
    const tot = minutesBy(planned);
    for (const ev of s.events) if (ev.studyMin && ev.subjectId) tot[ev.subjectId] += ev.studyMin;
    const sorted = [...s.subjects].sort((a, b) => a.prio - b.prio);
    for (let i = 0; i < sorted.length; i++)
      for (let j = i + 1; j < sorted.length; j++) {
        const hi = sorted[i];
        const lo = sorted[j];
        // Ausnahme: Prüfung des niedriger priorisierten Fachs liegt deutlich (> 7 Tage) früher.
        if (diffDays(examDate(s, lo.id), examDate(s, hi.id)) > 7) continue;
        expect(tot[lo.id], `${lo.name} (${tot[lo.id]}) ≤ ${hi.name} (${tot[hi.id]})`).toBeLessThanOrEqual(tot[hi.id] + 30);
      }
    // Das höchstpriorisierte Fach bekommt die meiste geplante Lernzeit (Kurstag Recht ist ein fester Termin).
    const plannedMin = minutesBy(s.blocks);
    expect(Math.max(...Object.values(plannedMin))).toBe(plannedMin.vwl);
  });

  it('bereitet jedes Fach bis zu seiner Prüfung vor (Prognose ≥ Ziel)', () => {
    for (const x of s.subjects)
      expect(s.planMeta!.projectedAtExam[x.id], x.name).toBeGreaterThanOrEqual(s.planMeta!.targets[x.id] - 0.01);
    expect(s.planMeta!.warnings).toHaveLength(0);
  });

  it('gibt jedem Block eine Begründung', () => {
    expect(planned.every((b) => b.reason.length > 20)).toBe(true);
  });
});

describe('Vorbereitungsstand', () => {
  it('mischt Verständnis und Abdeckung 50/50 und gewichtet neuere Sessions stärker', () => {
    const s = onboardedState(2, 2);
    expect(readinessOf(s, 'vwl', '2026-11-26')).toBeCloseTo(0.2, 5);
    const withSession: AppState = {
      ...s,
      sessions: [
        { id: 'a', date: '2026-12-10', subjectId: 'vwl', durationMin: 90, ertrag: 10, verstaendnis: 8, abdeckung: 6, notes: '', createdAt: '' },
      ],
    };
    const r = readinessOf(withSession, 'vwl', '2026-12-10');
    // Selbsteinschätzung ist 14 Tage alt (Gewicht 0,25), Session frisch (Gewicht 1) -> nahe 0,7
    expect(r).toBeGreaterThan(0.55);
    expect(r).toBeLessThan(0.7);
  });

  it('lässt eine Session mit wenig Ertrag schwächer eingehen', () => {
    const s = onboardedState(2, 2, '2026-12-10');
    const mk = (ertrag: number): AppState => ({
      ...s,
      sessions: [{ id: 'a', date: '2026-12-10', subjectId: 'mathe', durationMin: 90, ertrag, verstaendnis: 9, abdeckung: 9, notes: '', createdAt: '' }],
    });
    expect(readinessOf(mk(10), 'mathe', '2026-12-10')).toBeGreaterThan(readinessOf(mk(1), 'mathe', '2026-12-10'));
  });
});

describe('Szenario: FiBu eine Woche vor der Prüfung noch schlecht bewertet', () => {
  // Bis 08.01. alles erledigt; die übrigen Fächer laufen gut, FiBu wird am 08.01. bewertet.
  const base = completeBefore(onboardedState(), '2027-01-09', (b) =>
    b.subjectId === 'fibu' ? { verstaendnis: 5, abdeckung: 6 } : { verstaendnis: 7, abdeckung: 8 },
  );
  const clock = clockAt('2027-01-08', 18 * 60);
  const rate = (v: number, a: number) =>
    logSession(base, 'fibu', '2027-01-08', { ertrag: 8, verstaendnis: v, abdeckung: a, durationMin: 90, notes: 'Abschlüsse' }, clock)
      .state;
  const bad = rate(2, 3);
  const good = rate(8, 9);
  const window = (b: Block) => b.date >= '2027-01-09' && b.date <= '2027-01-14' && b.status === 'geplant';

  it('gibt FiBu in der letzten Woche deutlich mehr Zeit als bei guter Bewertung', () => {
    const mBad = minutesBy(bad.blocks, window).fibu ?? 0;
    const mGood = minutesBy(good.blocks, window).fibu ?? 0;
    expect(mBad).toBeGreaterThan(mGood + 90);
    // FiBu ist in dieser Woche das Fach mit der meisten Zeit.
    const tot = minutesBy(bad.blocks, window);
    expect(Math.max(...Object.values(tot))).toBe(tot.fibu);
  });

  it('ändert nur zukünftige Tage', () => {
    const before = base.blocks.filter((b) => b.date <= '2027-01-08');
    for (const b of before) expect(bad.blocks.find((x) => x.id === b.id)).toEqual(b);
  });

  it('meldet die Änderung als „+x h FiBu“', () => {
    const lines = bad.changeLog[0].lines.join(' ');
    expect(lines).toMatch(/\+[\d,]+ h FiBu/);
  });
});

describe('Szenario: „deutlich weniger Politik“', () => {
  const s = onboardedState();
  const clock = clockAt('2026-12-01', 9 * 60);
  const after = (scope: 'woche' | 'dauerhaft') =>
    addFeedback(s, { subjectId: 'politik', direction: -1, level: 2, scope, reason: 'zu viel' }, clock).state;
  const future = (b: Block) => b.date >= '2026-12-02' && b.status === 'geplant' && b.type !== 'nachbereitung';

  it('dauerhaft: weniger Politik insgesamt, aber weiter Endspurt und Lückenregel', () => {
    const before = minutesBy(s.blocks, future).politik;
    const st = after('dauerhaft');
    const now = minutesBy(st.blocks, future).politik;
    expect(now).toBeLessThan(before * 0.9);
    expect(maxIdleDays(st, 'politik', PLAN_START)).toBeLessThanOrEqual(4);
    expect(st.blocks.some((b) => b.date === '2027-02-03' && b.subjectId === 'politik' && b.role === 'endspurt')).toBe(true);
    // Die frei gewordene Zeit geht an andere Fächer.
    const others = (x: AppState) =>
      Object.entries(minutesBy(x.blocks, future)).reduce((a, [k, v]) => (k === 'politik' ? a : a + v), 0);
    expect(others(st)).toBeGreaterThan(others(s));
    expect(st.changeLog[0].trigger).toBe('deutlich weniger Politik');
  });

  it('nur diese Woche: wirkt in den nächsten 7 Tagen', () => {
    // Eine Woche suchen, in der Politik im Startplan mehr als nur Pflicht-Wiederholungen hat.
    const weekOf = (day: DateStr) => (b: Block) =>
      b.date > day && b.date <= addDays(day, 7) && b.type !== 'nachbereitung';
    const day = dateRange('2026-12-18', '2027-01-20').find((d) => (minutesBy(s.blocks, weekOf(d)).politik ?? 0) >= 240)!;
    expect(day).toBeDefined();
    const st = addFeedback(
      s,
      { subjectId: 'politik', direction: -1, level: 2, scope: 'woche', reason: '' },
      clockAt(day, 9 * 60),
    ).state;
    const before = minutesBy(s.blocks, weekOf(day)).politik ?? 0;
    expect(minutesBy(st.blocks, weekOf(day)).politik ?? 0).toBeLessThan(before);
    expect(feedbackFactor(st.feedback, 'politik', addDays(day, 3))).toBe(0.5);
    expect(feedbackFactor(st.feedback, 'politik', addDays(day, 10))).toBe(1);
  });
});

describe('Szenario: ein ganzer Tag verpasst', () => {
  const s0 = completeBefore(onboardedState(), '2026-12-11');
  // Gegenstück: derselbe Stand, aber der 10.12. wurde NICHT gemacht.
  const base = completeBefore(onboardedState(), '2026-12-10');
  const missedIds = base.blocks.filter((b) => b.date === '2026-12-10').map((b) => b.id);
  const missed = newDayCheck({ ...base, lastOpenDate: '2026-12-10' }, clockAt('2026-12-11', 8 * 60));
  const done = newDayCheck({ ...s0, lastOpenDate: '2026-12-10' }, clockAt('2026-12-11', 8 * 60));

  it('markiert die Blöcke des Tages als verpasst und lässt Vergangenes unangetastet', () => {
    expect(missedIds.length).toBeGreaterThan(0);
    for (const id of missedIds) expect(missed.state.blocks.find((b) => b.id === id)!.status).toBe('verpasst');
    const past = base.blocks.filter((b) => b.date < '2026-12-10');
    for (const b of past) expect(missed.state.blocks.find((x) => x.id === b.id)).toEqual(b);
    expect(missed.state.sessions).toEqual(base.sessions);
  });

  it('verteilt die verpasste Zeit auf die folgenden Tage', () => {
    const subj = new Set(base.blocks.filter((b) => b.date === '2026-12-10' && b.type !== 'nachbereitung').map((b) => b.subjectId));
    const fut = (b: Block) => b.date >= '2026-12-11' && b.status === 'geplant';
    const a = minutesBy(missed.state.blocks, fut);
    const b = minutesBy(done.state.blocks, fut);
    const sum = (m: Record<string, number>) => [...subj].reduce((acc, id) => acc + (m[id] ?? 0), 0);
    expect(sum(a)).toBeGreaterThan(sum(b));
    expect(missed.notice!.lines[0]).toMatch(/verpasste/);
  });

  it('läuft nur einmal pro Tag', () => {
    const again = newDayCheck(missed.state, clockAt('2026-12-11', 15 * 60));
    expect(again.notice).toBeNull();
    expect(again.state).toBe(missed.state);
  });
});

describe('Szenario: Prüfung wird verschoben', () => {
  const s = onboardedState();
  const recht = s.exams.find((e) => e.subjectId === 'recht')!;
  const moved = updateExam(s, { ...recht, date: '2027-01-27' }, clockAt('2026-12-01', 9 * 60)).state;

  it('plant Recht bis zum neuen Termin und nicht mehr danach', () => {
    expect(moved.blocks.some((b) => b.subjectId === 'recht' && b.date > '2027-01-20')).toBe(true);
    expect(moved.blocks.some((b) => b.subjectId === 'recht' && b.date >= '2027-01-27')).toBe(false);
  });

  it('verschiebt den Endspurt (17.–19.01. sind kein Recht-Endspurt mehr)', () => {
    for (const d of ['2027-01-17', '2027-01-18', '2027-01-19'])
      expect(moved.blocks.some((b) => b.date === d && b.role === 'endspurt' && b.subjectId === 'recht')).toBe(false);
    // Nachmittag nach der BWL-Prüfung (26.01.) gehört jetzt Recht.
    expect(moved.blocks.some((b) => b.date === '2027-01-26' && b.subjectId === 'recht' && b.role === 'endspurt')).toBe(true);
  });

  it('hält weiter alle harten Regeln ein', () => {
    for (const b of moved.blocks) expect(b.date < examDate(moved, b.subjectId)).toBe(true);
    // Drei Prüfungen an drei Tagen (26.–28.01.) lassen davor nur zwei Tage für die übrigen Fächer: „ca. 4“ = höchstens 5.
    for (const x of moved.subjects) expect(maxIdleDays(moved, x.id, '2026-12-02'), x.name).toBeLessThanOrEqual(5);
  });
});

describe('Neuplanung nach einer Bewertung', () => {
  const s = onboardedState();
  const blk = s.blocks.find((b) => b.date === '2026-12-01' && b.type !== 'nachbereitung')!;
  const res = rateBlock(s, blk.id, { ertrag: 9, verstaendnis: 6, abdeckung: 3, durationMin: 80, notes: 'Kap. 1' }, clockAt('2026-12-01', 15 * 60));

  it('speichert die Session und hakt den Block ab', () => {
    const b = res.state.blocks.find((x) => x.id === blk.id)!;
    expect(b.status).toBe('erledigt');
    const sess = res.state.sessions.find((x) => x.id === b.sessionId)!;
    expect(sess).toMatchObject({ durationMin: 80, ertrag: 9, verstaendnis: 6, abdeckung: 3, notes: 'Kap. 1', date: '2026-12-01' });
  });

  it('lässt heute und die Vergangenheit unverändert', () => {
    for (const b of s.blocks.filter((x) => x.date <= '2026-12-01' && x.id !== blk.id))
      expect(res.state.blocks.find((x) => x.id === b.id)).toEqual(b);
  });

  it('zeigt eine Änderungszusammenfassung', () => {
    expect(res.notice?.title).toMatch(/Bewertung/);
    expect(res.notice?.lines.length).toBeGreaterThan(0);
  });
});

describe('Stabilität: Bewertungen wirken in die richtige Richtung', () => {
  const start = newDayCheck(onboardedState(), clockAt('2026-11-30', 11 * 60 + 40)).state;
  const vwl = start.blocks.find((b) => b.date === '2026-11-30' && b.subjectId === 'vwl' && b.type !== 'nachbereitung')!;
  // Bis zur Prüfung betrachtet: innerhalb einer einzelnen Woche kann ein Block hin- und herwandern.
  const future = (b: Block) => b.date >= '2026-12-01' && b.status === 'geplant';
  const rate = (v: number, a: number) =>
    rateBlock(start, vwl.id, { ertrag: 8, verstaendnis: v, abdeckung: a, durationMin: len(vwl), notes: '' }, clockAt('2026-11-30', 13 * 60 + 20))
      .state;
  const before = minutesBy(start.blocks, future).vwl ?? 0;

  it('eine gute Bewertung bringt dem Fach nicht mehr Zeit', () => {
    expect(minutesBy(rate(6, 4).blocks, future).vwl ?? 0).toBeLessThanOrEqual(before + 30);
  });

  it('eine schlechte Bewertung nimmt dem Fach keine Zeit weg', () => {
    expect(minutesBy(rate(1, 1).blocks, future).vwl ?? 0).toBeGreaterThanOrEqual(before - 30);
  });

  it('gut bewertet bekommt weniger als schlecht bewertet', () => {
    expect(minutesBy(rate(8, 7).blocks, future).vwl ?? 0).toBeLessThan(minutesBy(rate(1, 1).blocks, future).vwl ?? 0);
  });

  it('ein verpasster Block nimmt dem Fach am nächsten Tag keine Zeit weg', () => {
    const rated = rate(5, 3);
    const missedVwl = rated.blocks.filter((b) => b.date === '2026-11-30' && b.subjectId === 'vwl' && b.status === 'geplant');
    expect(missedVwl.length).toBeGreaterThan(0);
    const next = newDayCheck(rated, clockAt('2026-12-01', 9 * 60)).state;
    const fut2 = (b: Block) => b.date >= '2026-12-02' && b.status === 'geplant';
    expect(minutesBy(next.blocks, fut2).vwl ?? 0).toBeGreaterThanOrEqual((minutesBy(rated.blocks, fut2).vwl ?? 0) - 30);
  });
});

describe('Änderungstext', () => {
  it('formatiert „+2 h Mathe, −1 h Politik“', () => {
    const mk = (subjectId: string, date: string, start: number, end: number): Block => ({
      id: `${subjectId}${date}${start}`, date, start, end, subjectId, type: 'lernen', role: 'haupt', reason: '', status: 'geplant',
    });
    const oldB = [mk('politik', '2026-12-02', 600, 660)];
    const newB = [mk('mathe', '2026-12-02', 600, 720)];
    const s = onboardedState();
    expect(diffText(planDiff(oldB, newB, '2026-12-01'), s.subjects)).toEqual(['+2 h Mathe', '−1 h Politik']);
  });
});
