import { useState } from 'react';
import { fmtDay, fmtTime } from '../domain/dates';
import { completeOnboarding } from '../store/actions';
import { useStore } from '../store/StoreContext';
import { Slider, subjectById, SubjectTag } from './common';

export function Onboarding() {
  const { state, run } = useStore();
  const [values, setValues] = useState<Record<string, { abdeckung: number; verstaendnis: number }>>(() =>
    Object.fromEntries(state.subjects.map((s) => [s.id, { abdeckung: 2, verstaendnis: 3 }])),
  );
  const set = (id: string, k: 'abdeckung' | 'verstaendnis', v: number) => setValues({ ...values, [id]: { ...values[id], [k]: v } });
  const exams = [...state.exams].sort((a, b) => (a.date < b.date ? -1 : 1));

  return (
    <section className="page onboarding">
      <header className="page-head">
        <h1>Willkommen 👋</h1>
      </header>
      <p>
        Dieser Lernplan verteilt deine Zeit bis zur letzten Prüfung und passt sich nach jeder Lernsession an. Schätz zuerst ein, wo du in
        jedem Fach stehst – das ist der Startwert.
      </p>
      <div className="card">
        <h2>Deine Prüfungen</h2>
        <ul className="plain">
          {exams.map((e) => (
            <li key={e.subjectId} className="row">
              <SubjectTag subject={subjectById(state, e.subjectId)} small />
              <span>
                {fmtDay(e.date)} {fmtTime(e.start)}
                {e.tentative && ' (vorläufig)'}
              </span>
              <span className="muted small">{e.title}</span>
            </li>
          ))}
        </ul>
        <p className="muted small">Termine kannst du später in den Einstellungen ändern.</p>
      </div>
      {[...state.subjects]
        .sort((a, b) => a.prio - b.prio)
        .map((s) => (
          <div key={s.id} className="card">
            <div className="row">
              <SubjectTag subject={s} />
              <span className="muted small">
                Prio {s.prio} · {s.course}
              </span>
            </div>
            <Slider
              label="Abdeckung"
              hint="Wie viel vom Stoff hast du schon durchgearbeitet?"
              value={values[s.id].abdeckung}
              onChange={(v) => set(s.id, 'abdeckung', v)}
              low="nichts"
              high="alles"
            />
            <Slider
              label="Verständnis"
              hint="Wie gut kannst du das, was du kennst?"
              value={values[s.id].verstaendnis}
              onChange={(v) => set(s.id, 'verstaendnis', v)}
              low="gar nicht"
              high="sicher"
            />
          </div>
        ))}
      <button className="btn primary wide" onClick={() => run((st, c) => completeOnboarding(st, values, c))}>
        Plan erstellen
      </button>
    </section>
  );
}
