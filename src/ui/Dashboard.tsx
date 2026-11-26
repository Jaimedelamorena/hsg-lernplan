import { useState } from 'react';
import { addDays, fmtDay, fmtHours, fmtTime, mondayOf } from '../domain/dates';
import type { Feedback, Subject } from '../domain/types';
import { feedbackMultiplier } from '../planner/planner';
import { readinessOf } from '../planner/readiness';
import { addFeedback, removeFeedback } from '../store/actions';
import { useStore } from '../store/StoreContext';
import { countdownText, pct, plannedMinutes, Seg, Sheet, subjectById, subjectColor, SubjectTag } from './common';
import { ReadinessChart } from './ReadinessChart';

type Ampel = 'gut' | 'knapp' | 'kritisch' | 'vorbei';
const AMPEL_TEXT: Record<Ampel, string> = { gut: 'Im Plan', knapp: 'Knapp', kritisch: 'Kritisch', vorbei: 'Geschrieben' };
const AMPEL_ICON: Record<Ampel, string> = { gut: '●', knapp: '▲', kritisch: '■', vorbei: '✓' };

function feedbackLabel(f: Feedback): string {
  return `${f.level === 2 ? 'deutlich' : 'etwas'} ${f.direction === 1 ? 'mehr' : 'weniger'}${f.scope === 'woche' ? ' (Woche)' : ''}`;
}

export function Dashboard({ openDay }: { openDay: (d: string) => void }) {
  const { state, clock, run } = useStore();
  const [fb, setFb] = useState<{ subject: Subject; direction: 1 | -1 } | null>(null);
  const today = clock.today;
  const meta = state.planMeta;

  const exams = [...state.exams].sort((a, b) => (a.date < b.date ? -1 : 1));
  const weekStart = mondayOf(today < state.settings.planStart ? state.settings.planStart : today);
  const weekEnd = addDays(weekStart, 6);
  const wkPlanned = plannedMinutes(state.blocks, (b) => b.date >= weekStart && b.date <= weekEnd);
  const wkDone = state.sessions.filter((s) => s.date >= weekStart && s.date <= weekEnd).reduce((a, s) => a + s.durationMin, 0);
  const pastPlanned = plannedMinutes(state.blocks, (b) => b.date < today || (b.date === today && b.status === 'erledigt'));
  const actual = state.sessions.reduce((a, s) => a + s.durationMin, 0);

  return (
    <section className="page">
      <header className="page-head">
        <h1>Übersicht</h1>
        {meta && <span className="muted small">Plan berechnet {new Date(meta.computedAt).toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' })}</span>}
      </header>

      {meta?.warnings.map((w) => (
        <div key={w} className="card warn" role="alert">
          ▲ {w}
        </div>
      ))}

      <div className="stats">
        <div className="stat">
          <span className="stat-label">Diese Woche geplant</span>
          <span className="stat-value">{fmtHours(wkPlanned)} h</span>
        </div>
        <div className="stat">
          <span className="stat-label">Diese Woche gelernt</span>
          <span className="stat-value">{fmtHours(wkDone)} h</span>
        </div>
        <div className="stat">
          <span className="stat-label">Bisher geplant / gelernt</span>
          <span className="stat-value">
            {fmtHours(pastPlanned)} / {fmtHours(actual)} h
          </span>
        </div>
      </div>

      <h2 className="section-title">Prüfungen</h2>
      <div className="exam-grid">
        {exams.map((ex) => {
          const s = subjectById(state, ex.subjectId)!;
          const r = readinessOf(state, s.id, today);
          const proj = meta?.projectedAtExam[s.id];
          const target = meta?.targets[s.id] ?? state.settings.targetReadiness;
          const remaining =
            plannedMinutes(state.blocks, (b) => b.subjectId === s.id && b.status === 'geplant' && b.date >= today && b.date < ex.date) +
            state.events
              .filter((e) => e.subjectId === s.id && e.studyMin && e.date >= today && e.date < ex.date)
              .reduce((a, e) => a + (e.studyMin ?? 0), 0);
          const doneMin = state.sessions.filter((x) => x.subjectId === s.id).reduce((a, x) => a + x.durationMin, 0);
          const ampel: Ampel =
            ex.date < today ? 'vorbei' : proj === undefined || proj >= target - 0.02 ? 'gut' : proj >= target - 0.15 ? 'knapp' : 'kritisch';
          const active = state.feedback.filter((f) => f.active && f.subjectId === s.id && (f.scope === 'dauerhaft' || addDays(f.date, 7) >= today));
          return (
            <article key={s.id} className="card exam-card" style={{ ['--sc' as string]: subjectColor(s.id) }}>
              <div className="row">
                <SubjectTag subject={s} />
                <span className="muted small">Prio {s.prio}</span>
                <span className={`ampel ${ampel} push`}>
                  {AMPEL_ICON[ampel]} {AMPEL_TEXT[ampel]}
                </span>
              </div>
              <button className="link exam-date" onClick={() => openDay(ex.date)}>
                {ex.title} · {fmtDay(ex.date)} {fmtTime(ex.start)}
                {ex.tentative && ' (vorläufig)'}
              </button>
              <div className="countdown">
                <strong>{countdownText(today, ex.date)}</strong>
                {ex.date >= today && <span> · noch {fmtHours(remaining)} h geplant</span>}
                <span className="muted"> · {fmtHours(doneMin)} h gelernt</span>
              </div>
              <div
                className="meter"
                role="img"
                aria-label={`Stand ${pct(r)} Prozent${proj !== undefined ? `, Prognose zur Prüfung ${pct(proj)} Prozent` : ''}, Ziel ${pct(target)} Prozent`}
              >
                <div className="meter-fill" style={{ width: `${pct(r)}%` }} />
                {proj !== undefined && ex.date >= today && <div className="meter-proj" style={{ left: `${pct(proj)}%` }} />}
                <div className="meter-target" style={{ left: `${pct(target)}%` }} />
              </div>
              <div className="meter-legend muted small">
                <span>Stand jetzt {pct(r)} %</span>
                {proj !== undefined && ex.date >= today && <span>Prognose zur Prüfung {pct(proj)} %</span>}
                <span>Ziel {pct(target)} %</span>
              </div>
              {ex.date >= today && (
                <div className="row fb-row">
                  <button className="btn small" onClick={() => setFb({ subject: s, direction: 1 })}>
                    Mehr {s.name}
                  </button>
                  <button className="btn small" onClick={() => setFb({ subject: s, direction: -1 })}>
                    Weniger {s.name}
                  </button>
                </div>
              )}
              {active.length > 0 && (
                <div className="chips">
                  {active.map((f) => (
                    <span key={f.id} className="chip">
                      {feedbackLabel(f)} (×{String(feedbackMultiplier(f)).replace('.', ',')})
                      <button
                        className="chip-x"
                        aria-label="Feedback zurücknehmen"
                        onClick={() => run((st, c) => removeFeedback(st, f.id, c))}
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>

      <h2 className="section-title">Stunden je Fach</h2>
      <HoursTable />

      <h2 className="section-title">Verlauf: Vorbereitungsstand</h2>
      <ReadinessChart />

      <h2 className="section-title">Letzte Neuplanungen</h2>
      {state.changeLog.length === 0 ? (
        <p className="muted">Noch keine.</p>
      ) : (
        <ul className="change-log">
          {state.changeLog.slice(0, 10).map((c, i) => (
            <li key={i}>
              <span className="muted small">{new Date(c.at).toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' })}</span>{' '}
              <strong>{c.trigger}</strong>: {c.lines.join(', ')}
            </li>
          ))}
        </ul>
      )}

      {fb && <FeedbackSheet subject={fb.subject} direction={fb.direction} onClose={() => setFb(null)} />}
    </section>
  );
}

function HoursTable() {
  const { state, clock } = useStore();
  const today = clock.today;
  const rows = state.subjects.map((s) => {
    const past = plannedMinutes(state.blocks, (b) => b.subjectId === s.id && (b.date < today || (b.date === today && b.status === 'erledigt')));
    const actual = state.sessions.filter((x) => x.subjectId === s.id).reduce((a, x) => a + x.durationMin, 0);
    const future = plannedMinutes(state.blocks, (b) => b.subjectId === s.id && b.status === 'geplant' && b.date >= today);
    return { s, past, actual, future, total: past + future };
  });
  const max = Math.max(1, ...rows.map((r) => Math.max(r.total, r.actual + r.future)));
  return (
    <div className="card table-card">
      <table className="hours">
        <thead>
          <tr>
            <th>Fach</th>
            <th>Bisher geplant</th>
            <th>Gelernt</th>
            <th>Noch geplant</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.s.id}>
              <td>
                <SubjectTag subject={r.s} small />
              </td>
              <td>{fmtHours(r.past)} h</td>
              <td>{fmtHours(r.actual)} h</td>
              <td>
                <span className="hbar-wrap">
                  <span className="hbar" style={{ width: `${(r.future / max) * 100}%`, background: subjectColor(r.s.id) }} />
                  <span>{fmtHours(r.future)} h</span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FeedbackSheet({ subject, direction: initial, onClose }: { subject: Subject; direction: 1 | -1; onClose: () => void }) {
  const { run } = useStore();
  const [direction, setDirection] = useState<1 | -1>(initial);
  const [level, setLevel] = useState<1 | 2>(1);
  const [scope, setScope] = useState<'woche' | 'dauerhaft'>('woche');
  const [reason, setReason] = useState('');
  return (
    <Sheet title={`${subject.name}: mehr oder weniger?`} onClose={onClose}>
      <Seg
        label="Richtung"
        value={direction}
        onChange={setDirection}
        options={[
          { value: 1, label: 'Mehr' },
          { value: -1, label: 'Weniger' },
        ]}
      />
      <Seg
        label="Stärke"
        value={level}
        onChange={setLevel}
        options={[
          { value: 1, label: 'etwas' },
          { value: 2, label: 'deutlich' },
        ]}
      />
      <Seg
        label="Zeitraum"
        value={scope}
        onChange={setScope}
        options={[
          { value: 'woche', label: 'Nur diese Woche' },
          { value: 'dauerhaft', label: 'Dauerhaft' },
        ]}
      />
      <p className="muted small">
        Faktor ×{String(feedbackMultiplier({ direction, level })).replace('.', ',')} auf den Bedarf
        {scope === 'woche' ? ' für die nächsten 7 Tage' : ' bis zur Prüfung'}. Die Regeln (Endspurt, max. 4 Tage Pause) gelten weiter.
      </p>
      <label className="field">
        <span>Grund (optional)</span>
        <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="z. B. Übungsblatt fällig" />
      </label>
      <div className="sheet-actions">
        <button
          className="btn primary"
          onClick={() => {
            run((s, c) => addFeedback(s, { subjectId: subject.id, direction, level, scope, reason }, c));
            onClose();
          }}
        >
          Übernehmen & neu planen
        </button>
      </div>
    </Sheet>
  );
}
