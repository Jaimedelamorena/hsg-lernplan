import { addDays, diffDays, fmtDay } from '../domain/dates';
import type {
  AppState,
  Block,
  BlockRole,
  BlockType,
  DateStr,
  Exam,
  Feedback,
  PlanMeta,
  Settings,
  Subject,
} from '../domain/types';
import { buildDayBases, carve, type DayBase } from './days';
import { len } from './intervals';
import { lastRatings, readinessOf } from './readiness';

/* ------------------------------------------------------------------ */
/* Mehr/weniger-Feedback                                               */
/* ------------------------------------------------------------------ */

export function feedbackMultiplier(fb: Pick<Feedback, 'direction' | 'level'>): number {
  if (fb.direction === 1) return fb.level === 2 ? 1.7 : 1.3;
  return fb.level === 2 ? 0.5 : 0.75;
}

/** Faktor eines Fachs an einem Tag: dauerhafte Wünsche immer, Wochen-Wünsche 7 Tage ab dem Tag des Feedbacks. */
export function feedbackFactor(feedback: Feedback[], subjectId: string, date: DateStr): number {
  let f = 1;
  for (const fb of feedback) {
    if (!fb.active || fb.subjectId !== subjectId) continue;
    if (fb.scope === 'dauerhaft' || (date >= fb.date && date <= addDays(fb.date, 7))) f *= feedbackMultiplier(fb);
  }
  return Math.min(4, Math.max(0.2, f));
}

export function permanentFactor(feedback: Feedback[], subjectId: string): number {
  return feedbackFactor(
    feedback.filter((f) => f.scope === 'dauerhaft'),
    subjectId,
    '0000-01-01',
  );
}

/** Zielstand am Prüfungstag; ein dauerhaftes „weniger“ senkt ihn, ein „mehr“ hebt ihn leicht. */
export function targetFor(settings: Settings, permFactor: number): number {
  const adj = permFactor < 1 ? -0.3 * (1 - permFactor) : 0.05 * (permFactor - 1);
  return Math.min(0.97, Math.max(0.5, settings.targetReadiness + adj));
}

/* ------------------------------------------------------------------ */
/* Endspurt                                                            */
/* ------------------------------------------------------------------ */

/**
 * Tag -> Fach im Endspurt. Endspurt = die letzten `finalDays` Tage vor der Prüfung, aber nicht vor der
 * vorherigen Prüfung (am Tag der vorherigen Prüfung nur der Nachmittag). Bei Überschneidung gewinnt die
 * frühere Prüfung.
 */
export function endspurtMap(exams: Exam[], settings: Settings): Map<DateStr, string> {
  const sorted = [...exams].sort((a, b) => (a.date < b.date ? -1 : 1));
  const map = new Map<DateStr, string>();
  sorted.forEach((ex) => {
    const prev = sorted.filter((o) => o.date < ex.date).map((o) => o.date).pop();
    for (let k = 1; k <= settings.finalDays; k++) {
      const d = addDays(ex.date, -k);
      if (prev && d < prev) continue;
      if (!map.has(d)) map.set(d, ex.subjectId);
    }
  });
  return map;
}

/* ------------------------------------------------------------------ */
/* Simulation                                                          */
/* ------------------------------------------------------------------ */

interface SimCtx {
  state: AppState;
  s: Settings;
  bases: DayBase[];
  subjects: Subject[];
  examOf: Record<string, Exam | undefined>;
  startR: Record<string, number>;
  startCov: Record<string, number>;
  startLast: Record<string, DateStr>;
  endspurt: Map<DateStr, string>;
  /** Tage mit Platz für Lernblöcke, aufsteigend */
  studyDays: DateStr[];
  /** wie viele Fächer (außer dem Endspurt-Fach) an diesem Tag drankommen können */
  othersSlots: Map<DateStr, number>;
  /** feste Lerntage (Nachbereitung, Kurstage) je Fach */
  fixedStudy: Record<string, DateStr[]>;
  /** Lernzeit der letzten 7 Tage vor `from`, damit eine Neuplanung nicht „vergisst“, was schon dran war */
  history: { total: number; alloc: Record<string, number> };
}

interface SimResult {
  blocks: Block[];
  rAtExam: Record<string, number>;
  totals: Record<string, number>;
}

function urgency(s: Settings, daysToExam: number): number {
  return 1 + s.urgencyStrength * Math.exp(-Math.max(0, daysToExam) / s.urgencyDays);
}

const pct = (r: number) => Math.round(r * 100);

function tageText(t: number): string {
  return t === 1 ? 'morgen' : `in ${t} Tagen`;
}

function fmtFactor(f: number): string {
  return String(Math.round(f * 100) / 100).replace('.', ',');
}

export function chooseType(role: BlockRole, r: number, cov: number, t: number, idx: number): BlockType {
  if (role === 'luecke' || role === 'reise') return 'wiederholung';
  if (role === 'endspurt') return idx % 2 === 0 ? 'altklausur' : 'wiederholung';
  if (r >= 0.7 || (t <= 10 && r >= 0.45 && cov >= 0.8)) return 'altklausur';
  if (cov < 0.7) return idx === 0 ? 'lernen' : 'aufgaben';
  return 'aufgaben';
}

function typeWhy(type: BlockType, r: number, cov: number, t: number, idx: number): string {
  switch (type) {
    case 'lernen':
      return `Art „Lernen“, weil erst etwa ${pct(cov)} % des Stoffs durchgearbeitet sind: neuen Stoff erarbeiten.`;
    case 'aufgaben':
      return cov < 0.7 && idx > 0
        ? `Art „Aufgaben“: das eben Gelernte direkt an Aufgaben anwenden.`
        : `Art „Aufgaben“, weil der Stoff größtenteils durchgearbeitet ist (${pct(cov)} %): mit Übungen festigen.`;
    case 'altklausur':
      return t <= 10 && r < 0.7
        ? `Art „Altklausur“, weil die Prüfung näher rückt und der Stoff durchgearbeitet ist.`
        : `Art „Altklausur“, weil der Stand schon hoch ist (${pct(r)} %): unter Prüfungsbedingungen üben.`;
    default:
      return '';
  }
}

function simulate(ctx: SimCtx, mult: Record<string, number>): SimResult {
  const { s, subjects, examOf } = ctx;
  const R: Record<string, number> = { ...ctx.startR };
  const cov: Record<string, number> = { ...ctx.startCov };
  const last: Record<string, DateStr> = { ...ctx.startLast };
  const deficit: Record<string, number> = {};
  const totals: Record<string, number> = {};
  const rAtExam: Record<string, number> = {};
  subjects.forEach((x) => {
    deficit[x.id] = 0;
    totals[x.id] = 0;
  });
  // Startwert der Bedarfskonten aus den letzten Tagen: wer zuletzt viel dran war, ist erst später wieder dran.
  if (ctx.history.total > 0 && ctx.bases.length > 0) {
    const d0 = ctx.bases[0].date;
    const sc: Record<string, number> = {};
    for (const x of subjects) {
      const t = diffDays(d0, examOf[x.id]!.date);
      sc[x.id] = x.weight * Math.max(0, 1 - ctx.startR[x.id]) * urgency(s, t) * feedbackFactor(ctx.state.feedback, x.id, d0) * (mult[x.id] ?? 1);
    }
    const sum = Object.values(sc).reduce((a, b) => a + b, 0);
    if (sum > 0)
      for (const x of subjects)
        deficit[x.id] = Math.max(-360, Math.min(360, (ctx.history.total * sc[x.id]) / sum - (ctx.history.alloc[x.id] ?? 0)));
  }
  const blocks: Block[] = [];
  const subj = (id: string) => subjects.find((x) => x.id === id)!;
  const grow = (id: string, min: number) => {
    const effort = Math.max(1, subj(id).effortHours);
    R[id] = Math.min(1, R[id] + min / 60 / effort);
    cov[id] = Math.min(1, cov[id] + min / 60 / (effort * 0.75));
    totals[id] += min;
  };

  for (const base of ctx.bases) {
    const d = base.date;
    for (const x of subjects) if (examOf[x.id]?.date === d) rAtExam[x.id] = R[x.id];

    // Feste Lernzeit: bereits feste Blöcke, Nachbereitung, ganztägige Kurse.
    for (const k of base.keptStudy) last[k.subjectId] = d;
    for (const nb of base.nbBlocks) {
      blocks.push({ ...nb });
      grow(nb.subjectId, len(nb));
      last[nb.subjectId] = d;
    }
    for (const lt of base.lernTermine) {
      grow(lt.subjectId, lt.min);
      last[lt.subjectId] = d;
    }

    const active = subjects
      .filter((x) => {
        const ex = examOf[x.id];
        return ex && ex.date > d;
      })
      .sort((a, b) => (examOf[a.id]!.date < examOf[b.id]!.date ? -1 : 1));
    if (!base.window || base.capMin < s.minBlockMin || active.length === 0) continue;

    let e = ctx.endspurt.get(d);
    if (e && !active.some((x) => x.id === e)) e = undefined;
    if (base.kind === 'pruefung' && !e) e = active[0].id; // Nachmittag nach einer Prüfung: nächste Prüfung

    const score: Record<string, number> = {};
    for (const x of active) {
      const t = diffDays(d, examOf[x.id]!.date);
      score[x.id] =
        x.weight * Math.max(0, 1 - R[x.id]) * urgency(s, t) * feedbackFactor(ctx.state.feedback, x.id, d) * (mult[x.id] ?? 1);
    }

    const pre = carve(base.free, base.capMin, s, 0);
    const capTotal = pre.main.reduce((a, b) => a + len(b), 0);
    if (capTotal === 0) continue;

    // Anspruch (Bedarf) für heute gutschreiben: freie Lernzeit + Nachbereitung, ohne Endspurt-Anteil.
    const pool = active.filter((x) => x.id !== e);
    const nbMinToday = base.nbBlocks.reduce((a, b) => a + len(b), 0);
    const distributable = (e ? 0 : capTotal) + nbMinToday;
    const sumScore = pool.reduce((a, x) => a + score[x.id], 0);
    if (sumScore > 0) for (const x of pool) deficit[x.id] += (distributable * score[x.id]) / sumScore;
    for (const nb of base.nbBlocks) if (deficit[nb.subjectId] !== undefined) deficit[nb.subjectId] -= len(nb);

    // Lückenregel mit Vorausschau: Bis wann muss jedes Fach spätestens wieder drankommen?
    const daysIdle = (id: string) => diffDays(last[id], d) - 1;
    const deadline = (id: string) => addDays(last[id], s.maxGapDays + 1);
    const coveredByFixed = (id: string, until: DateStr) =>
      (ctx.fixedStudy[id] ?? []).some((x) => x > d && x <= until);
    const futureStudy = ctx.studyDays.filter((x) => x > d);
    const mustToday: string[] = [];
    const pending: string[] = [];
    for (const x of pool) {
      const dl = deadline(x.id);
      if (examOf[x.id]!.date <= dl) continue; // Prüfung kommt vorher, Endspurt deckt es ab
      if (coveredByFixed(x.id, dl)) continue;
      if (!futureStudy.some((fd) => fd <= dl)) mustToday.push(x.id);
      else pending.push(x.id);
    }
    // Reicht der Platz der nächsten Tage für alle fälligen Fächer? Sonst einige schon heute.
    const pulled: string[] = [];
    {
      // EDF-Prüfung: Wer nicht bis zum übernächsten Lerntag warten kann, muss bis zum nächsten dran sein.
      let rest = [...pending].sort((a, b) => (deadline(a) < deadline(b) ? -1 : 1));
      let slots = 0;
      const horizon = futureStudy.slice(0, 6);
      horizon.forEach((fd, i) => {
        slots += ctx.othersSlots.get(fd) ?? 0;
        const nextFd = horizon[i + 1];
        const due = rest.filter((id) => (nextFd ? deadline(id) < nextFd : deadline(id) <= fd));
        const excess = due.length - slots;
        for (let k = 0; k < excess; k++) pulled.push(due[k]);
        slots = Math.max(0, slots - due.length);
        rest = rest.filter((id) => !due.includes(id));
      });
    }
    const forcedAll = [
      ...mustToday.sort((a, b) => daysIdle(b) - daysIdle(a) || score[b] - score[a]),
      ...pulled.sort((a, b) => daysIdle(b) - daysIdle(a) || score[b] - score[a]),
    ];

    let maxReserved: number;
    if (base.kind === 'pruefung') maxReserved = 0;
    else if (base.kind === 'reise') maxReserved = 0; // Reisetag: alles ist Wiederholung
    else if (e) maxReserved = Math.floor(((1 - s.finalShare) * capTotal) / s.reviewMin);
    else maxReserved = Math.max(0, s.maxSubjectsPerDay - 1);

    // Fällige Fächer mit hohem Bedarf bekommen statt einer kurzen Wiederholung einen normalen Block.
    const topByDeficit = pool
      .filter((x) => score[x.id] > 0)
      .sort((a, b) => deficit[b.id] - deficit[a.id])
      .slice(0, s.maxMainSubjects)
      .map((x) => x.id);
    let mainForced: string[] = [];
    let reservedFor: string[] = [];
    let overflow: string[] = [];
    for (const id of forcedAll) {
      if (!e && base.kind !== 'pruefung' && topByDeficit.includes(id) && mainForced.length < s.maxMainSubjects)
        mainForced.push(id);
      else if (reservedFor.length < maxReserved) reservedFor.push(id);
      else overflow.push(id);
    }
    let { main, reserved } = carve(base.free, base.capMin, s, reservedFor.length);
    if (mainForced.length > main.length) {
      // Kein Platz für einen normalen Block: fällige Fächer bekommen eine Wiederholung.
      const all = [...mainForced, ...reservedFor, ...overflow];
      const n = Math.max(maxReserved, Math.min(all.length, s.maxSubjectsPerDay));
      reservedFor = all.slice(0, n);
      overflow = all.slice(n);
      mainForced = [];
      ({ main, reserved } = carve(base.free, base.capMin, s, reservedFor.length));
    }
    reservedFor = reservedFor.slice(0, reserved.length);
    const priority = new Set([...mainForced, ...overflow, ...(base.kind === 'reise' ? forcedAll : [])]);

    const perSubjectIdx: Record<string, number> = {};
    const push = (iv: { start: number; end: number }, id: string, role: BlockRole, rank: number) => {
      const x = subj(id);
      const ex = examOf[id]!;
      const t = diffDays(d, ex.date);
      const idx = perSubjectIdx[id] ?? 0;
      perSubjectIdx[id] = idx + 1;
      const r = R[id];
      const c = cov[id];
      const type = chooseType(role, r, c, t, idx);
      let reason = '';
      if (role === 'endspurt') {
        reason =
          (base.kind === 'pruefung' ? 'Nach der heutigen Prüfung: ' : '') +
          `Endspurt – ${x.name}-Prüfung ${fmtDay(ex.date)} (${tageText(t)}). In den letzten Tagen vor der Prüfung bekommt dieses Fach fast die ganze Zeit. ` +
          (type === 'altklausur' ? 'Altklausur unter Prüfungsbedingungen.' : 'Fehler und Zusammenfassungen wiederholen.');
      } else if (role === 'luecke') {
        const idle = daysIdle(id);
        reason = `Seit ${idle} ${idle === 1 ? 'Tag' : 'Tagen'} nichts mehr in ${x.name}. Kurze Wiederholung, damit kein Fach länger als ${s.maxGapDays} Tage liegen bleibt.`;
      } else if (role === 'reise') {
        reason = `${base.label || 'Reisetag'}: nur leichte Wiederholung in ${x.name}.`;
      } else {
        const f = feedbackFactor(ctx.state.feedback, id, d);
        const m = mult[id] ?? 1;
        reason =
          `${x.name}: Prio ${x.prio}, Stand ${pct(r)} %, Prüfung ${fmtDay(ex.date)} (${tageText(t)}). ` +
          (priority.has(id) && daysIdle(id) >= 2
            ? `Seit ${daysIdle(id)} Tagen nicht mehr dran, darf nicht länger liegen bleiben. `
            : rank === 0
              ? 'Größter offener Bedarf heute. '
              : 'Zweitgrößter offener Bedarf heute. ') +
          (f > 1.01 ? `Du wolltest mehr ${x.name} (×${fmtFactor(f)}). ` : '') +
          (f < 0.99 ? `Du wolltest weniger ${x.name} (×${fmtFactor(f)}). ` : '') +
          (m > 1.2 ? 'Wird vorgezogen, damit das Fach bis zur Prüfung sitzt. ' : '') +
          typeWhy(type, r, c, t, idx);
      }
      blocks.push({
        id: `${d}_${iv.start}_${id}`,
        date: d,
        start: iv.start,
        end: iv.end,
        subjectId: id,
        type,
        role,
        reason: reason.trim(),
        status: 'geplant',
      });
      grow(id, len(iv));
      deficit[id] -= len(iv);
      last[id] = d;
    };

    if (e && base.kind !== 'reise') {
      for (const iv of main) push(iv, e, 'endspurt', 0);
    } else {
      const role: BlockRole = base.kind === 'reise' ? 'reise' : 'haupt';
      const reservedSet = new Set(reservedFor);
      const subjectsToday = new Set<string>(reservedFor);
      const mainSet = new Set<string>();
      const blocksToday: Record<string, number> = {};
      const closed = new Set<string>();
      const maxMain = Math.max(1, Math.min(s.maxMainSubjects, s.maxSubjectsPerDay - reservedFor.length));
      let cur: string | null = null;
      let rank = -1;
      for (const iv of main) {
        const eligible = (relax: boolean) =>
          pool.filter((x) => {
            // Fächer mit Wiederholungsblock nur, wenn sonst niemand mehr passt (max. Fächer pro Tag).
            if (reservedSet.has(x.id)) return relax;
            if (score[x.id] <= 0 && !priority.has(x.id)) return false;
            if (!relax) {
              if (closed.has(x.id)) return false;
              if ((blocksToday[x.id] ?? 0) >= s.maxBlocksPerSubject) return false;
            }
            if (mainSet.has(x.id)) return true;
            return mainSet.size < maxMain && subjectsToday.size < s.maxSubjectsPerDay;
          });
        let cands = eligible(false);
        if (cands.length === 0) cands = eligible(true);
        if (cands.length === 0) break;
        // Bald fällige Fächer (Lückenregel) bevorzugen, damit später keine Notfall-Wiederholungen nötig sind.
        const dueBonus = (id: string) => {
          const left = diffDays(d, deadline(id));
          return left <= 1 ? 120 : left === 2 ? 60 : 0;
        };
        const value = (id: string) =>
          deficit[id] +
          (id === cur ? s.blockMin : 0) +
          (mainSet.has(id) ? 0 : dueBonus(id)) +
          (priority.has(id) && !mainSet.has(id) ? 10000 : 0);
        let best = cands[0].id;
        for (const x of cands) if (value(x.id) > value(best)) best = x.id;
        if (best !== cur) {
          if (cur) closed.add(cur);
          cur = best;
          rank = Math.min(1, rank + 1);
        }
        mainSet.add(best);
        subjectsToday.add(best);
        blocksToday[best] = (blocksToday[best] ?? 0) + 1;
        push(iv, best, role, rank);
      }
    }
    reserved.forEach((iv, i) => {
      const id = reservedFor[i];
      if (id) push(iv, id, 'luecke', 0);
    });
  }

  for (const x of subjects) if (rAtExam[x.id] === undefined && examOf[x.id]) rAtExam[x.id] = R[x.id];
  blocks.sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1));
  return { blocks, rAtExam, totals };
}

/* ------------------------------------------------------------------ */
/* Neuplanung                                                          */
/* ------------------------------------------------------------------ */

export interface ReplanOptions {
  today: DateStr;
  from: DateStr;
  nowMin: number | null; // nur wenn from === today: früheste Startzeit
  computedAt?: string;
}

export interface ReplanResult {
  blocks: Block[];
  meta: PlanMeta;
}

export function lastExamDate(state: AppState): DateStr {
  return state.exams.map((e) => e.date).sort().pop() ?? state.settings.planStart;
}

/**
 * Paare (höher, niedriger priorisiert), für die die Prioritätsregel gilt: Ausnahmen sind eine deutlich
 * frühere Prüfung des niedrigeren Fachs oder ein manueller „mehr“-Wunsch.
 */
export function prioPairs(
  subjects: Subject[],
  examOf: Record<string, Exam | undefined>,
  feedback: Feedback[],
): [string, string][] {
  const pairs: [string, string][] = [];
  const sorted = [...subjects].sort((a, b) => a.prio - b.prio);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const hi = sorted[i];
      const lo = sorted[j];
      const eh = examOf[hi.id];
      const el = examOf[lo.id];
      if (!eh || !el) continue;
      if (diffDays(el.date, eh.date) > 7) continue; // Prüfung des niedrigeren Fachs deutlich früher
      if (permanentFactor(feedback, lo.id) > permanentFactor(feedback, hi.id) + 0.01) continue; // manuell angefordert
      pairs.push([hi.id, lo.id]);
    }
  }
  return pairs;
}

export function replan(state: AppState, opts: ReplanOptions): ReplanResult {
  const s = state.settings;
  const from = opts.from < s.planStart ? s.planStart : opts.from;
  const nowMin = from === opts.today ? opts.nowMin : null;
  const to = lastExamDate(state);

  const kept = state.blocks.filter((b) => b.date < from || b.status !== 'geplant');
  const examOf: Record<string, Exam | undefined> = {};
  state.subjects.forEach((x) => (examOf[x.id] = state.exams.find((e) => e.subjectId === x.id)));
  const subjects = state.subjects.filter((x) => examOf[x.id] && examOf[x.id]!.date > from);

  // Startstand: Bewertungen + noch offene, behaltene Blöcke zwischen heute und from (Prognose).
  const startR: Record<string, number> = {};
  const startCov: Record<string, number> = {};
  const startLast: Record<string, DateStr> = {};
  for (const x of state.subjects) {
    let r = readinessOf(state, x.id, opts.today);
    let c = lastRatings(state, x.id).abdeckung / 10;
    for (const b of kept)
      if (b.subjectId === x.id && b.status === 'geplant' && b.date >= opts.today && b.date < from) {
        r += len(b) / 60 / Math.max(1, x.effortHours);
        c += len(b) / 60 / Math.max(1, x.effortHours * 0.75);
      }
    startR[x.id] = Math.min(1, r);
    startCov[x.id] = Math.min(1, c);
    const dates = [
      ...state.sessions.filter((z) => z.subjectId === x.id && z.date < from).map((z) => z.date),
      ...kept.filter((b) => b.subjectId === x.id && b.status !== 'verpasst' && b.date < from).map((b) => b.date),
      ...state.events
        .filter((ev) => ev.subjectId === x.id && ev.kind === 'lerntermin' && ev.date < from)
        .map((ev) => ev.date),
    ].sort();
    // Ohne frühere Lernzeit beginnt die Lückenzählung am Tag vor dem Planstart.
    startLast[x.id] = dates.pop() ?? addDays(from, -1);
  }

  const bases = buildDayBases(state, from, to, nowMin, kept.filter((b) => b.date >= from));
  const endspurt = endspurtMap(state.exams.filter((e) => e.date >= from), s);

  const studyDays: DateStr[] = [];
  const othersSlots = new Map<DateStr, number>();
  for (const b of bases) {
    const capacity =
      b.kind !== 'pruefung' && !!b.window && b.capMin >= s.minBlockMin && b.free.some((iv) => len(iv) >= s.reviewMin);
    if (!capacity) continue;
    studyDays.push(b.date);
    if (endspurt.has(b.date)) {
      const total = carve(b.free, b.capMin, s, 0).main.reduce((a, iv) => a + len(iv), 0);
      othersSlots.set(b.date, Math.floor(((1 - s.finalShare) * total) / s.reviewMin));
    } else if (b.kind === 'reise') othersSlots.set(b.date, 1);
    else othersSlots.set(b.date, s.maxSubjectsPerDay);
  }
  const fixedStudy: Record<string, DateStr[]> = {};
  for (const b of bases) {
    for (const nb of b.nbBlocks) (fixedStudy[nb.subjectId] ??= []).push(b.date);
    for (const lt of b.lernTermine) (fixedStudy[lt.subjectId] ??= []).push(b.date);
  }

  // Lernzeit der letzten 7 Tage (erledigte und heute noch offene Blöcke, eigene Sessions, Kurstage).
  const histFrom = addDays(from, -7) < s.planStart ? s.planStart : addDays(from, -7);
  const history = { total: 0, alloc: {} as Record<string, number> };
  const addHist = (id: string, min: number) => {
    if (!subjects.some((x) => x.id === id)) return;
    history.total += min;
    history.alloc[id] = (history.alloc[id] ?? 0) + min;
  };
  for (const b of kept)
    if (b.date >= histFrom && b.date < from && (b.status === 'erledigt' || (b.status === 'geplant' && b.date >= opts.today)))
      addHist(b.subjectId, len(b));
  for (const z of state.sessions) if (!z.blockId && z.date >= histFrom && z.date < from) addHist(z.subjectId, z.durationMin);

  const ctx: SimCtx = {
    state,
    s,
    bases,
    subjects,
    examOf,
    startR,
    startCov,
    startLast,
    endspurt,
    studyDays,
    othersSlots,
    fixedStudy,
    history,
  };

  const targets: Record<string, number> = {};
  subjects.forEach((x) => (targets[x.id] = targetFor(s, permanentFactor(state.feedback, x.id))));
  const pairs = prioPairs(subjects, examOf, state.feedback);

  // Kalibrierung: Fächer, die ihren Zielstand nicht erreichen, werden vorgezogen; ein niedriger
  // priorisiertes Fach, das bei ähnlichem Bedarf mehr Zeit bekäme als ein höheres, wird gebremst.
  // Warmstart mit den Faktoren der letzten Planung: kleine Änderungen führen so nicht zu Sprüngen im Plan.
  const boost: Record<string, number> = {};
  const guard: Record<string, number> = {};
  const prev = state.planMeta;
  subjects.forEach((x) => {
    boost[x.id] = prev?.guards ? (prev.boosts[x.id] ?? 1) : 1;
    guard[x.id] = prev?.guards?.[x.id] ?? 1;
  });
  let best: {
    res: SimResult;
    obj: number;
    boost: Record<string, number>;
    guard: Record<string, number>;
  } | null = null;
  for (let iter = 0; iter < 30; iter++) {
    const mult: Record<string, number> = {};
    subjects.forEach((x) => (mult[x.id] = boost[x.id] * guard[x.id]));
    const res = simulate(ctx, mult);
    const shortfall = subjects.reduce((a, x) => a + Math.max(0, targets[x.id] - res.rAtExam[x.id]), 0);
    // Prioritätsregel: Das niedriger priorisierte Fach darf höchstens so viel mehr Zeit bekommen,
    // wie sein offener Bedarf größer ist (bei gleichem Stand also nicht mehr als das höhere).
    const allowed = (hi: string, lo: string) =>
      res.totals[hi] * Math.max(1, (1 - startR[lo]) / Math.max(0.05, 1 - startR[hi]));
    const violations = pairs.filter(([hi, lo]) => res.totals[lo] > allowed(hi, lo));
    const obj = shortfall * 100 + violations.reduce((a, [hi, lo]) => a + (res.totals[lo] - allowed(hi, lo)) / 60, 0);
    if (!best || obj < best.obj - 1e-9) best = { res, obj, boost: { ...boost }, guard: { ...guard } };
    let changed = false;
    for (const x of subjects) {
      const r = res.rAtExam[x.id];
      if (r < targets[x.id] - 0.01 && boost[x.id] < 8) {
        boost[x.id] *= 1.25;
        changed = true;
      } else if (r > targets[x.id] + 0.06 && boost[x.id] > 1) {
        boost[x.id] = Math.max(1, boost[x.id] / 1.1);
        changed = true;
      }
    }
    for (const [, lo] of violations) {
      if (res.rAtExam[lo] >= targets[lo] - 0.01 && guard[lo] > 0.15) {
        guard[lo] *= 0.8;
        changed = true;
      }
    }
    if (!changed) break;
  }

  const res = best!.res;
  const warnings: string[] = [];
  for (const x of subjects) {
    const r = res.rAtExam[x.id];
    if (r < targets[x.id] - 0.05)
      warnings.push(
        `${x.name} erreicht nach aktuellem Plan bis zur Prüfung nur etwa ${pct(r)} % (Ziel ${pct(targets[x.id])} %). Mehr Lernzeit einplanen oder Gewichte anpassen.`,
      );
  }

  return {
    blocks: [...kept, ...res.blocks].sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1)),
    meta: {
      computedAt: opts.computedAt ?? new Date().toISOString(),
      from,
      startReadiness: startR,
      targets,
      projectedAtExam: res.rAtExam,
      boosts: best!.boost,
      guards: best!.guard,
      warnings,
    },
  };
}
