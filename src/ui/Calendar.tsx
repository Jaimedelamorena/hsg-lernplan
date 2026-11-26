import { useState } from 'react';
import { addDays, dateRange, fmtDay, fmtDuration, fmtShort, fmtTime, mondayOf, WEEKDAY_SHORT } from '../domain/dates';
import type { Block, CalEvent, DateStr } from '../domain/types';
import { BLOCK_TYPE_LABEL, EVENT_KIND_LABEL } from '../domain/types';
import { len } from '../planner/intervals';
import { lastExamDate } from '../planner/planner';
import { useStore } from '../store/StoreContext';
import { Seg, subjectById, subjectColor, SubjectTag } from './common';

const START_H = 8;
const END_H = 21;
const PX = 0.8; // Pixel pro Minute

type Sel = { kind: 'block'; b: Block } | { kind: 'event'; e: CalEvent } | null;

export function Calendar({ date, openDay }: { date: DateStr; openDay: (d: DateStr) => void }) {
  const { state } = useStore();
  const [mode, setMode] = useState<'woche' | 'gesamt'>('woche');
  const [week, setWeek] = useState<DateStr>(mondayOf(date));

  return (
    <section className="page wide">
      <header className="page-head">
        <h1>Kalender</h1>
        <Seg
          label="Ansicht"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'woche', label: 'Woche' },
            { value: 'gesamt', label: 'Gesamt' },
          ]}
        />
      </header>
      <div className="legend">
        {state.subjects.map((s) => (
          <SubjectTag key={s.id} subject={s} small />
        ))}
        <span className="tag small">
          <span className="dot hatch" aria-hidden /> Vorlesung/Termin
        </span>
      </div>
      {mode === 'woche' ? (
        <WeekView week={week} setWeek={setWeek} openDay={openDay} />
      ) : (
        <Overview
          openWeek={(d) => {
            setWeek(mondayOf(d));
            setMode('woche');
          }}
        />
      )}
    </section>
  );
}

function WeekView({ week, setWeek, openDay }: { week: DateStr; setWeek: (d: DateStr) => void; openDay: (d: DateStr) => void }) {
  const { state, clock } = useStore();
  const [sel, setSel] = useState<Sel>(null);
  const days = dateRange(week, addDays(week, 6));
  const hours = Array.from({ length: END_H - START_H + 1 }, (_, i) => START_H + i);
  const top = (min: number) => (Math.max(min, START_H * 60) - START_H * 60) * PX;
  const height = (a: number, b: number) => Math.max(14, (Math.min(b, END_H * 60) - Math.max(a, START_H * 60)) * PX);
  const total = days.reduce(
    (acc, d) => acc + state.blocks.filter((b) => b.date === d && b.status !== 'verpasst').reduce((a, b) => a + len(b), 0),
    0,
  );

  return (
    <>
      <div className="week-nav">
        <button className="icon-btn" onClick={() => setWeek(addDays(week, -7))} aria-label="Vorherige Woche">
          ‹
        </button>
        <div className="center">
          <strong>
            {fmtShort(week)} – {fmtShort(addDays(week, 6))}
          </strong>
          <div className="muted small">{fmtDuration(total)} Lernzeit geplant</div>
        </div>
        <button className="icon-btn" onClick={() => setWeek(addDays(week, 7))} aria-label="Nächste Woche">
          ›
        </button>
      </div>
      <div className="week">
        <div className="week-head">
          <div />
          {days.map((d, i) => {
            const ov = state.settings.dayOverrides.find((o) => o.date === d);
            return (
              <button key={d} className={`wd${d === clock.today ? ' today' : ''}`} onClick={() => openDay(d)}>
                <span>{WEEKDAY_SHORT[i]}</span>
                <strong>{d.slice(8)}</strong>
                {ov && <span className="wd-ov">{ov.kind === 'frei' ? 'frei' : 'Reise'}</span>}
              </button>
            );
          })}
        </div>
        <div className="week-body" style={{ height: (END_H - START_H) * 60 * PX }}>
          <div className="hours-col">
            {hours.map((h) => (
              <span key={h} style={{ top: (h - START_H) * 60 * PX }}>
                {h}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const ov = state.settings.dayOverrides.find((o) => o.date === d);
            return (
              <div key={d} className={`day-col${ov?.kind === 'frei' ? ' off' : ''}`}>
                {hours.map((h) => (
                  <div key={h} className="hline" style={{ top: (h - START_H) * 60 * PX }} />
                ))}
                {state.events
                  .filter((e) => e.date === d)
                  .map((e) => (
                    <button
                      key={e.id}
                      className="cal-item ev"
                      style={{ top: top(e.start), height: height(e.start, e.end), ['--sc' as string]: subjectColor(e.subjectId) }}
                      onClick={() => setSel({ kind: 'event', e })}
                      title={`${e.title} ${fmtTime(e.start)}–${fmtTime(e.end)}`}
                    >
                      {subjectById(state, e.subjectId)?.name ?? e.title.split(' ')[0]}
                    </button>
                  ))}
                {state.exams
                  .filter((x) => x.date === d)
                  .map((x) => (
                    <div
                      key={x.subjectId}
                      className="cal-item exam"
                      style={{ top: top(x.start), height: height(x.start, x.start + x.durationMin), ['--sc' as string]: subjectColor(x.subjectId) }}
                    >
                      ★ {subjectById(state, x.subjectId)?.name}
                    </div>
                  ))}
                {state.blocks
                  .filter((b) => b.date === d)
                  .map((b) => (
                    <button
                      key={b.id}
                      className={`cal-item blk ${b.status}${b.type === 'nachbereitung' ? ' nb' : ''}`}
                      style={{ top: top(b.start), height: height(b.start, b.end), ['--sc' as string]: subjectColor(b.subjectId) }}
                      onClick={() => setSel({ kind: 'block', b })}
                      title={`${subjectById(state, b.subjectId)?.name} · ${BLOCK_TYPE_LABEL[b.type]} ${fmtTime(b.start)}–${fmtTime(b.end)}`}
                    >
                      <span className="ci-name">{subjectById(state, b.subjectId)?.name}</span>
                      <span className="ci-type">{BLOCK_TYPE_LABEL[b.type]}</span>
                    </button>
                  ))}
              </div>
            );
          })}
        </div>
      </div>
      {sel && (
        <div className="card detail" style={{ ['--sc' as string]: subjectColor(sel.kind === 'block' ? sel.b.subjectId : sel.e.subjectId) }}>
          {sel.kind === 'block' ? (
            <>
              <div className="row">
                <SubjectTag subject={subjectById(state, sel.b.subjectId)} />
                <span className="badge">{BLOCK_TYPE_LABEL[sel.b.type]}</span>
                <span className="muted small">
                  {fmtDay(sel.b.date)} {fmtTime(sel.b.start)}–{fmtTime(sel.b.end)}
                </span>
                <button className="icon-btn push" onClick={() => setSel(null)} aria-label="Schließen">
                  ✕
                </button>
              </div>
              <p className="reason">{sel.b.reason}</p>
              <button className="btn small" onClick={() => openDay(sel.b.date)}>
                Tag öffnen
              </button>
            </>
          ) : (
            <div className="row">
              <strong>{sel.e.title}</strong>
              <span className="badge outline">{EVENT_KIND_LABEL[sel.e.kind]}</span>
              <span className="muted small">
                {fmtDay(sel.e.date)} {fmtTime(sel.e.start)}–{fmtTime(sel.e.end)}
              </span>
              <button className="icon-btn push" onClick={() => setSel(null)} aria-label="Schließen">
                ✕
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function Overview({ openWeek }: { openWeek: (d: DateStr) => void }) {
  const { state, clock } = useStore();
  const start = mondayOf(state.settings.planStart);
  const lastSunday = addDays(mondayOf(addDays(lastExamDate(state), 5)), 6);
  const days = dateRange(start, lastSunday);
  const weeks: DateStr[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  const maxMin = 360;

  return (
    <div className="overview">
      <div className="ov-head">
        {WEEKDAY_SHORT.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      {weeks.map((wk) => (
        <div key={wk[0]} className="ov-week">
          {wk.map((d) => {
            const blocks = state.blocks.filter((b) => b.date === d && b.status !== 'verpasst');
            const bySub = new Map<string, number>();
            blocks.forEach((b) => bySub.set(b.subjectId, (bySub.get(b.subjectId) ?? 0) + len(b)));
            state.events
              .filter((e) => e.date === d && e.studyMin && e.subjectId)
              .forEach((e) => bySub.set(e.subjectId!, (bySub.get(e.subjectId!) ?? 0) + e.studyMin!));
            const exams = state.exams.filter((x) => x.date === d);
            const ov = state.settings.dayOverrides.find((o) => o.date === d);
            const outside = d < state.settings.planStart || d > lastExamDate(state);
            const totalMin = [...bySub.values()].reduce((a, b) => a + b, 0);
            const label = [...bySub.entries()]
              .map(([id, m]) => `${subjectById(state, id)?.name} ${fmtDuration(m)}`)
              .join(', ');
            return (
              <button
                key={d}
                className={`ov-day${d === clock.today ? ' today' : ''}${ov?.kind === 'frei' ? ' off' : ''}${outside ? ' outside' : ''}`}
                onClick={() => openWeek(d)}
                title={`${fmtDay(d)}${label ? ': ' + label : ''}`}
                aria-label={`${fmtDay(d)}${exams.length ? ', Prüfung ' + exams.map((x) => subjectById(state, x.subjectId)?.name).join(', ') : ''}${label ? ', ' + label : ''}`}
              >
                <span className="ov-num">{d.slice(8)}{d.endsWith('-01') ? `.${d.slice(5, 7)}.` : ''}</span>
                {exams.map((x) => (
                  <span key={x.subjectId} className="ov-exam" style={{ ['--sc' as string]: subjectColor(x.subjectId) }}>
                    ★ {subjectById(state, x.subjectId)?.name}
                  </span>
                ))}
                {ov?.kind === 'frei' && !exams.length && <span className="ov-off">frei</span>}
                {totalMin > 0 && (
                  <span className="ov-bar" style={{ height: `${Math.min(100, (totalMin / maxMin) * 100)}%` }}>
                    {[...bySub.entries()].map(([id, m]) => (
                      <span key={id} style={{ flexGrow: m, background: subjectColor(id) }} />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
      <p className="muted small">Balkenhöhe = geplante Lernzeit des Tages, Farben = Fächer. Tippen öffnet die Woche.</p>
    </div>
  );
}
