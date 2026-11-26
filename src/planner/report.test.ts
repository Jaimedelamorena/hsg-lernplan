// Kein echter Test: gibt den kompletten Startplan aus (npm run plan-report), zum Prüfen von Hand.
import { test } from 'vitest';
import { addDays, fmtHours } from '../domain/dates';
import { minutesBy, onboardedState, planReport } from './testkit';

test('Plan-Bericht', () => {
  const s = onboardedState();
  const out: string[] = [];
  out.push(planReport(s, '2026-11-30', '2027-02-08'));
  const tot = minutesBy(s.blocks);
  for (const ev of s.events) if (ev.studyMin && ev.subjectId) tot[ev.subjectId] = (tot[ev.subjectId] ?? 0) + ev.studyMin;
  out.push('\nSumme geplant je Fach inkl. Kurstag (h):');
  for (const x of s.subjects) {
    const ex = s.exams.find((e) => e.subjectId === x.id)!;
    out.push(
      `${x.name.padEnd(11)} prio ${x.prio}  ${fmtHours(tot[x.id] ?? 0).padStart(5)} h  Prüfung ${ex.date}  Ziel ${Math.round(
        s.planMeta!.targets[x.id] * 100,
      )} %  Prognose ${Math.round(s.planMeta!.projectedAtExam[x.id] * 100)} %  Boost ${s.planMeta!.boosts[x.id].toFixed(2)}`,
    );
  }
  out.push('Warnungen: ' + (s.planMeta!.warnings.join(' | ') || 'keine'));
  // Längste Lücken je Fach
  for (const x of s.subjects) {
    const ex = s.exams.find((e) => e.subjectId === x.id)!.date;
    const dates = new Set(s.blocks.filter((b) => b.subjectId === x.id).map((b) => b.date));
    s.events.filter((e) => e.subjectId === x.id && e.studyMin).forEach((e) => dates.add(e.date));
    let idle = 0;
    const gaps: string[] = [];
    for (let d = '2026-11-30'; d < ex; d = addDays(d, 1)) {
      if (dates.has(d)) {
        if (idle >= 4) gaps.push(`${idle} Tage bis ${d}`);
        idle = 0;
      } else idle++;
    }
    out.push(`Lücken ≥4 ${x.name}: ${gaps.join(', ') || '-'}`);
  }
  console.log(out.join('\n'));
});
