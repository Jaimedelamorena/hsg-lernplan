import { useState } from 'react';
import { addDays, fmtDay, fmtDayLong, fmtDuration, fmtTime } from '../domain/dates';
import type { Block, CalEvent, DateStr, Exam } from '../domain/types';
import { BLOCK_TYPE_LABEL, EVENT_KIND_LABEL } from '../domain/types';
import { phaseOf } from '../planner/days';
import { len } from '../planner/intervals';
import { useStore } from '../store/StoreContext';
import { countdownText, plannedMinutes, subjectById, subjectColor, SubjectTag } from './common';
import { RatingSheet, type RatingTarget } from './RatingSheet';

type Item =
  | { kind: 'event'; start: number; ev: CalEvent }
  | { kind: 'exam'; start: number; ex: Exam }
  | { kind: 'block'; start: number; b: Block };

export function Today({ date, setDate }: { date: DateStr; setDate: (d: DateStr) => void }) {
  const { state, clock } = useStore();
  const [rating, setRating] = useState<RatingTarget | null>(null);
  const [openReason, setOpenReason] = useState<string | null>(null);

  const today = clock.today;
  const isPast = date < today;
  const isToday = date === today;
  const canCheck = date <= today && date >= state.settings.planStart;

  const items: Item[] = [
    ...state.events.filter((e) => e.date === date).map((ev) => ({ kind: 'event' as const, start: ev.start, ev })),
    ...state.exams.filter((e) => e.date === date).map((ex) => ({ kind: 'exam' as const, start: ex.start, ex })),
    ...state.blocks.filter((b) => b.date === date).map((b) => ({ kind: 'block' as const, start: b.start, b })),
  ].sort((a, b) => a.start - b.start);

  const dayBlocks = state.blocks.filter((b) => b.date === date);
  const planned = plannedMinutes(dayBlocks, (b) => b.status !== 'verpasst');
  const done = plannedMinutes(dayBlocks, (b) => b.status === 'erledigt');
  const freeSessions = state.sessions.filter((s) => s.date === date && !s.blockId && !s.eventId);
  const override = state.settings.dayOverrides.find((o) => o.date === date);
  const upcoming = state.exams.filter((e) => e.date >= date).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
  const phase = phaseOf(state.settings, date) === 'vorlesungszeit' ? 'Vorlesungszeit' : 'Lernphase';

  return (
    <section className="page">
      <header className="page-head">
        <div className="day-nav">
          <button className="icon-btn" onClick={() => setDate(addDays(date, -1))} aria-label="Vorheriger Tag">
            ‹
          </button>
          <div className="day-title">
            <h1>{isToday ? 'Heute' : fmtDay(date)}</h1>
            <span className="muted">{fmtDayLong(date)}</span>
          </div>
          <button className="icon-btn" onClick={() => setDate(addDays(date, 1))} aria-label="Nächster Tag">
            ›
          </button>
        </div>
        {date !== (today < state.settings.planStart ? state.settings.planStart : today) && (
          <button className="btn small ghost" onClick={() => setDate(today < state.settings.planStart ? state.settings.planStart : today)}>
            {today < state.settings.planStart ? 'Zum Planstart' : 'Zu heute'}
          </button>
        )}
      </header>

      {date < state.settings.planStart ? (
        <div className="card info">
          Der Plan startet am <strong>{fmtDayLong(state.settings.planStart)}</strong>. Vorher wird nichts geplant.
          <div>
            <button className="btn small" onClick={() => setDate(state.settings.planStart)}>
              Ersten Plantag ansehen
            </button>
          </div>
        </div>
      ) : (
        <div className="chips">
          <span className="chip">{phase}</span>
          {override && <span className="chip warn">{override.label || (override.kind === 'frei' ? 'Frei' : 'Reisetag')}</span>}
          {planned > 0 && (
            <span className="chip">
              {fmtDuration(planned)} Lernzeit{done > 0 ? ` · ${fmtDuration(done)} erledigt` : ''}
            </span>
          )}
          {upcoming && (
            <span className="chip">
              {subjectById(state, upcoming.subjectId)?.name}-Prüfung {countdownText(date, upcoming.date)}
            </span>
          )}
        </div>
      )}

      {date >= state.settings.planStart && items.length === 0 && (
        <div className="card empty">
          {override?.kind === 'frei' ? 'Freier Tag – genieß ihn.' : 'Für diesen Tag ist nichts geplant.'}
        </div>
      )}

      <ol className="timeline">
        {items.map((it) => {
          if (it.kind === 'exam') {
            const s = subjectById(state, it.ex.subjectId);
            return (
              <li key={'x' + it.ex.subjectId} className="item exam" style={{ ['--sc' as string]: subjectColor(s?.id) }}>
                <div className="time">{fmtTime(it.ex.start)}</div>
                <div className="body">
                  <div className="row">
                    <strong>Prüfung: {it.ex.title}</strong>
                  </div>
                  <div className="muted">
                    <SubjectTag subject={s} small /> {it.ex.durationMin} min{it.ex.tentative ? ' · Termin vorläufig' : ''}
                  </div>
                </div>
              </li>
            );
          }
          if (it.kind === 'event') {
            const ev = it.ev;
            const s = subjectById(state, ev.subjectId);
            const logged = state.sessions.find((x) => x.eventId === ev.id);
            return (
              <li key={ev.id} className="item event" style={{ ['--sc' as string]: subjectColor(ev.subjectId) }}>
                <div className="time">
                  {fmtTime(ev.start)}
                  <span>{fmtTime(ev.end)}</span>
                </div>
                <div className="body">
                  <div className="row">
                    <strong>{ev.title}</strong>
                    <span className="badge outline">{EVENT_KIND_LABEL[ev.kind]}</span>
                  </div>
                  <div className="muted">
                    {s ? <SubjectTag subject={s} small /> : 'belegte Zeit, kein Lernfach'}
                    {ev.kind === 'lerntermin' && ' · zählt als Lernzeit'}
                  </div>
                  {ev.kind === 'lerntermin' && canCheck && (
                    <button className="btn small" onClick={() => setRating({ type: 'event', event: ev })}>
                      {logged ? `Bewertet: Ertrag ${logged.ertrag}, Verständnis ${logged.verstaendnis}` : 'Als Session bewerten'}
                    </button>
                  )}
                </div>
              </li>
            );
          }
          const b = it.b;
          const s = subjectById(state, b.subjectId);
          const sess = b.sessionId ? state.sessions.find((x) => x.id === b.sessionId) : undefined;
          const open = openReason === b.id;
          return (
            <li
              key={b.id}
              className={`item block ${b.status}${b.type === 'nachbereitung' ? ' nb' : ''}`}
              style={{ ['--sc' as string]: subjectColor(b.subjectId) }}
            >
              <div className="time">
                {fmtTime(b.start)}
                <span>{fmtTime(b.end)}</span>
              </div>
              <div className="body">
                <div className="row">
                  <SubjectTag subject={s} />
                  <span className="badge">{BLOCK_TYPE_LABEL[b.type]}</span>
                  <span className="muted small">{fmtDuration(len(b))}</span>
                </div>
                {b.status === 'erledigt' && sess && (
                  <div className="done-line">
                    ✓ {fmtDuration(sess.durationMin)} · Ertrag {sess.ertrag} · Verständnis {sess.verstaendnis} · Abdeckung{' '}
                    {sess.abdeckung}
                    {sess.notes && <> · „{sess.notes}“</>}
                  </div>
                )}
                {b.status === 'verpasst' && <div className="missed-line">verpasst – die Zeit wurde neu verteilt</div>}
                <button className="link" onClick={() => setOpenReason(open ? null : b.id)} aria-expanded={open}>
                  {open ? 'Begründung ausblenden' : 'Warum dieser Block?'}
                </button>
                {open && <p className="reason">{b.reason}</p>}
              </div>
              <div className="check">
                {canCheck ? (
                  <button
                    className={`checkbox${b.status === 'erledigt' ? ' on' : ''}`}
                    onClick={() => setRating({ type: 'block', block: b })}
                    aria-label={b.status === 'erledigt' ? 'Bewertung ändern' : 'Abhaken und bewerten'}
                  >
                    {b.status === 'erledigt' ? '✓' : ''}
                  </button>
                ) : (
                  <span className="checkbox disabled" aria-hidden />
                )}
              </div>
            </li>
          );
        })}
        {freeSessions.map((fs) => (
          <li key={fs.id} className="item block erledigt" style={{ ['--sc' as string]: subjectColor(fs.subjectId) }}>
            <div className="time">–</div>
            <div className="body">
              <div className="row">
                <SubjectTag subject={subjectById(state, fs.subjectId)} />
                <span className="badge">Eigene Session</span>
              </div>
              <div className="done-line">
                ✓ {fmtDuration(fs.durationMin)} · Ertrag {fs.ertrag} · Verständnis {fs.verstaendnis} · Abdeckung {fs.abdeckung}
                {fs.notes && <> · „{fs.notes}“</>}
              </div>
            </div>
            <div className="check">
              <button className="checkbox on" onClick={() => setRating({ type: 'session', session: fs })} aria-label="Bearbeiten">
                ✓
              </button>
            </div>
          </li>
        ))}
      </ol>

      {canCheck && (
        <button className="btn ghost wide" onClick={() => setRating({ type: 'free', date })}>
          + Ungeplante Session eintragen
        </button>
      )}
      {isPast && date >= state.settings.planStart && (
        <p className="muted small center">Vergangene Blöcke kannst du nachträglich abhaken.</p>
      )}

      {rating && <RatingSheet target={rating} onClose={() => setRating(null)} />}
    </section>
  );
}
