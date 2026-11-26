import { useState } from 'react';
import { fmtDayLong, fmtDuration, fmtTime } from '../domain/dates';
import type { Session } from '../domain/types';
import { BLOCK_TYPE_LABEL } from '../domain/types';
import { useStore } from '../store/StoreContext';
import { subjectById, SubjectTag } from './common';
import { RatingSheet } from './RatingSheet';

export function Logbook() {
  const { state } = useStore();
  const [filter, setFilter] = useState<string>('alle');
  const [edit, setEdit] = useState<Session | null>(null);

  const sessions = state.sessions
    .filter((s) => filter === 'alle' || s.subjectId === filter)
    .sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : a.date < b.date ? 1 : -1));
  const days = [...new Set(sessions.map((s) => s.date))];
  const missedByDay = (d: string) =>
    state.blocks.filter((b) => b.date === d && b.status === 'verpasst' && (filter === 'alle' || b.subjectId === filter));
  const total = sessions.reduce((a, s) => a + s.durationMin, 0);

  return (
    <section className="page">
      <header className="page-head">
        <h1>Lern-Logbuch</h1>
        <span className="muted">
          {sessions.length} Sessions · {fmtDuration(total)}
        </span>
      </header>
      <div className="chips scroll" role="group" aria-label="Nach Fach filtern">
        <button className={`chip btn-chip${filter === 'alle' ? ' on' : ''}`} onClick={() => setFilter('alle')}>
          Alle
        </button>
        {state.subjects.map((s) => (
          <button key={s.id} className={`chip btn-chip${filter === s.id ? ' on' : ''}`} onClick={() => setFilter(s.id)}>
            <SubjectTag subject={s} small />
          </button>
        ))}
      </div>

      {days.length === 0 && (
        <div className="card empty">
          Noch keine Einträge. Hake in „Heute“ einen Block ab und bewerte ihn – dann erscheint er hier.
        </div>
      )}

      {days.map((d) => {
        const list = sessions.filter((s) => s.date === d);
        const missed = missedByDay(d);
        return (
          <div key={d} className="log-day">
            <h2>
              {fmtDayLong(d)} <span className="muted">· {fmtDuration(list.reduce((a, s) => a + s.durationMin, 0))}</span>
            </h2>
            <ul className="log-list">
              {list.map((s) => {
                const block = s.blockId ? state.blocks.find((b) => b.id === s.blockId) : undefined;
                const ev = s.eventId ? state.events.find((e) => e.id === s.eventId) : undefined;
                return (
                  <li key={s.id}>
                    <button className="log-entry" onClick={() => setEdit(s)}>
                      <span className="row">
                        <SubjectTag subject={subjectById(state, s.subjectId)} />
                        <span className="muted small">
                          {block
                            ? `${BLOCK_TYPE_LABEL[block.type]} · ${fmtTime(block.start)}–${fmtTime(block.end)}`
                            : ev
                              ? ev.title
                              : 'eigene Session'}
                        </span>
                        <strong className="push">{fmtDuration(s.durationMin)}</strong>
                      </span>
                      {s.notes && <span className="notes">{s.notes}</span>}
                      <span className="ratings">
                        <span>Ertrag {s.ertrag}</span>
                        <span>Verständnis {s.verstaendnis}</span>
                        <span>Abdeckung {s.abdeckung}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {missed.length > 0 && (
              <p className="muted small">
                Verpasst: {missed.map((b) => `${subjectById(state, b.subjectId)?.name} ${fmtTime(b.start)}`).join(', ')}
              </p>
            )}
          </div>
        );
      })}

      {edit && <RatingSheet target={{ type: 'session', session: edit }} onClose={() => setEdit(null)} />}
    </section>
  );
}
