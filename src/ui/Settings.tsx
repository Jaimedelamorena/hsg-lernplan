import { useState, type ReactNode } from 'react';
import { fmtDay, fmtTime, parseTime, WEEKDAY_LONG } from '../domain/dates';
import { createSeedState } from '../domain/seed';
import type { CalEvent, DayOverride, DayWindow, EventKind, Exam, Phase, Settings as S, Subject } from '../domain/types';
import { EVENT_KIND_LABEL } from '../domain/types';
import { type IcsCandidate, parseIcs } from '../ics/ics';
import { lastExamDate } from '../planner/planner';
import {
  addEvents,
  deleteEvent,
  forceReplan,
  newId,
  updateExam,
  updateSettings,
  updateSubjects,
} from '../store/actions';
import { exportJson, importJson } from '../store/storage';
import { TEST_MODE, useStore } from '../store/StoreContext';
import { subjectById, SubjectTag } from './common';

function Section({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="card section" open={open}>
      <summary>{title}</summary>
      <div className="section-body">{children}</div>
    </details>
  );
}

function Num({ label, value, onChange, step = 1, min = 0, max, suffix }: {
  label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; suffix?: string;
}) {
  return (
    <label className="field inline">
      <span>{label}</span>
      <span className="num">
        <input type="number" value={value} step={step} min={min} max={max} onChange={(e) => onChange(Number(e.target.value))} />
        {suffix && <span className="unit">{suffix}</span>}
      </span>
    </label>
  );
}

function TimeInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <input
      type="time"
      aria-label={label}
      value={fmtTime(value)}
      onChange={(e) => {
        const t = parseTime(e.target.value);
        if (t !== null) onChange(t);
      }}
    />
  );
}

export function SettingsPage() {
  return (
    <section className="page">
      <header className="page-head">
        <h1>Einstellungen</h1>
      </header>
      <ExamsSection />
      <WindowsSection />
      <DaysSection />
      <BlocksSection />
      <SubjectsSection />
      <RulesSection />
      <EventsSection />
      <IcsSection />
      <DataSection />
    </section>
  );
}

function ExamsSection() {
  const { state, run } = useStore();
  const [draft, setDraft] = useState<Record<string, Exam>>({});
  const exams = [...state.exams].sort((a, b) => (a.date < b.date ? -1 : 1));
  return (
    <Section title="Prüfungstermine" open>
      <p className="muted small">Änderst du einen Termin, wird ab morgen neu geplant.</p>
      {exams.map((ex) => {
        const d = draft[ex.subjectId] ?? ex;
        const set = (patch: Partial<Exam>) => setDraft({ ...draft, [ex.subjectId]: { ...d, ...patch } });
        const changed = JSON.stringify(d) !== JSON.stringify(ex);
        return (
          <div key={ex.subjectId} className="exam-row">
            <div className="row">
              <SubjectTag subject={subjectById(state, ex.subjectId)} />
              <span className="small muted">{ex.title}</span>
            </div>
            <div className="row wrap">
              <input type="date" aria-label="Datum" value={d.date} onChange={(e) => e.target.value && set({ date: e.target.value })} />
              <TimeInput label="Beginn" value={d.start} onChange={(v) => set({ start: v })} />
              <label className="small">
                <input type="number" aria-label="Dauer in Minuten" value={d.durationMin} min={10} step={5} onChange={(e) => set({ durationMin: Number(e.target.value) })} /> min
              </label>
              <label className="small check-label">
                <input type="checkbox" checked={d.tentative} onChange={(e) => set({ tentative: e.target.checked })} /> vorläufig
              </label>
              {changed && (
                <button
                  className="btn small primary"
                  onClick={() => {
                    run((s, c) => updateExam(s, d, c));
                    const n = { ...draft };
                    delete n[ex.subjectId];
                    setDraft(n);
                  }}
                >
                  Speichern
                </button>
              )}
            </div>
          </div>
        );
      })}
    </Section>
  );
}

function useSettingsDraft(): [S, (p: Partial<S>) => void, boolean, () => void] {
  const { state, run } = useStore();
  const [d, setD] = useState<S | null>(null);
  const cur = d ?? state.settings;
  const set = (p: Partial<S>) => setD({ ...cur, ...p });
  const save = () => {
    if (d) run((s, c) => updateSettings(s, d, c));
    setD(null);
  };
  return [cur, set, d !== null, save];
}

function SaveBar({ dirty, save }: { dirty: boolean; save: () => void }) {
  return dirty ? (
    <div className="sheet-actions">
      <button className="btn primary" onClick={save}>
        Speichern & neu planen
      </button>
    </div>
  ) : null;
}

function WindowsSection() {
  const [cur, set, dirty, save] = useSettingsDraft();
  const phases: [Phase, string][] = [
    ['vorlesungszeit', `Vorlesungszeit (bis ${fmtDay(cur.lectureEnd)})`],
    ['lernphase', 'Lernphase'],
  ];
  const setWin = (p: Phase, i: number, w: DayWindow | null) => {
    const arr = [...cur.windows[p]];
    arr[i] = w;
    set({ windows: { ...cur.windows, [p]: arr } });
  };
  return (
    <Section title="Lernzeiten pro Wochentag">
      <p className="muted small">
        Lernfenster je Tag. Vorlesungen darin verkürzen die Lernzeit. „max.“ begrenzt die Stunden (z. B. am Wochenende).
      </p>
      {phases.map(([p, label]) => (
        <div key={p} className="win-table">
          <h3>{label}</h3>
          {cur.windows[p].map((w, i) => (
            <div key={i} className="row wrap win-row">
              <label className="check-label wd-label">
                <input
                  type="checkbox"
                  checked={!!w}
                  onChange={(e) => setWin(p, i, e.target.checked ? { start: 600, end: 1020, maxMin: null } : null)}
                />
                {WEEKDAY_LONG[i]}
              </label>
              {w ? (
                <>
                  <TimeInput label="von" value={w.start} onChange={(v) => setWin(p, i, { ...w, start: v })} />
                  <span>–</span>
                  <TimeInput label="bis" value={w.end} onChange={(v) => setWin(p, i, { ...w, end: v })} />
                  <label className="small">
                    max.{' '}
                    <input
                      type="number"
                      aria-label="maximale Stunden"
                      min={0}
                      step={0.5}
                      value={w.maxMin === null ? '' : w.maxMin / 60}
                      placeholder="–"
                      onChange={(e) => setWin(p, i, { ...w, maxMin: e.target.value === '' ? null : Math.round(Number(e.target.value) * 60) })}
                    />{' '}
                    h
                  </label>
                </>
              ) : (
                <span className="muted small">frei</span>
              )}
            </div>
          ))}
        </div>
      ))}
      <SaveBar dirty={dirty} save={save} />
    </Section>
  );
}

function DaysSection() {
  const [cur, set, dirty, save] = useSettingsDraft();
  const [date, setDate] = useState('');
  const [kind, setKind] = useState<DayOverride['kind']>('reise');
  const [label, setLabel] = useState('');
  const list = [...cur.dayOverrides].sort((a, b) => (a.date < b.date ? -1 : 1));
  return (
    <Section title="Freie Tage & Reisetage">
      <p className="muted small">
        Frei = nichts planen. Reisetag = nur {cur.travelMin / 60} h leichte Wiederholung (z. B. Fahrt Madrid ↔ St. Gallen).
      </p>
      <ul className="plain">
        {list.map((o) => (
          <li key={o.date} className="row">
            <span>{fmtDay(o.date)}</span>
            <span className={`chip${o.kind === 'frei' ? ' warn' : ''}`}>{o.kind === 'frei' ? 'frei' : 'Reisetag'}</span>
            <span className="muted">{o.label}</span>
            <button className="icon-btn push" aria-label="Entfernen" onClick={() => set({ dayOverrides: cur.dayOverrides.filter((x) => x.date !== o.date) })}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      <div className="row wrap">
        <input type="date" aria-label="Datum" value={date} onChange={(e) => setDate(e.target.value)} />
        <select aria-label="Art" value={kind} onChange={(e) => setKind(e.target.value as DayOverride['kind'])}>
          <option value="reise">Reisetag</option>
          <option value="frei">frei</option>
        </select>
        <input type="text" aria-label="Bezeichnung" placeholder="z. B. Flug nach Madrid" value={label} onChange={(e) => setLabel(e.target.value)} />
        <button
          className="btn small"
          disabled={!date}
          onClick={() => {
            set({ dayOverrides: [...cur.dayOverrides.filter((x) => x.date !== date), { date, kind, label }] });
            setDate('');
            setLabel('');
          }}
        >
          Hinzufügen
        </button>
      </div>
      <Num label="Lernzeit an Reisetagen" value={cur.travelMin} step={15} suffix="min" onChange={(v) => set({ travelMin: v })} />
      <SaveBar dirty={dirty} save={save} />
    </Section>
  );
}

function BlocksSection() {
  const [cur, set, dirty, save] = useSettingsDraft();
  const { state } = useStore();
  return (
    <Section title="Blöcke, Pausen & Nachbereitung">
      <Num label="Lernblock" value={cur.blockMin} step={15} min={30} suffix="min" onChange={(v) => set({ blockMin: v })} />
      <Num label="Längster Block" value={cur.maxBlockMin} step={15} min={cur.blockMin} suffix="min" onChange={(v) => set({ maxBlockMin: v })} />
      <Num label="Kürzester Block" value={cur.minBlockMin} step={15} min={15} suffix="min" onChange={(v) => set({ minBlockMin: v })} />
      <Num label="Pause zwischen Blöcken" value={cur.breakMin} step={5} suffix="min" onChange={(v) => set({ breakMin: v })} />
      <Num label="Mittagspause" value={cur.lunchMin} step={15} suffix="min" onChange={(v) => set({ lunchMin: v })} />
      <Num label="Wiederholungsblock" value={cur.reviewMin} step={15} min={15} suffix="min" onChange={(v) => set({ reviewMin: v })} />
      <Num label="Nachbereitung pro Vorlesung/Übung" value={cur.nbDefaultMin} step={5} suffix="min" onChange={(v) => set({ nbDefaultMin: v })} />
      {state.subjects.map((s) => (
        <Num
          key={s.id}
          label={`… davon abweichend ${s.name}`}
          value={cur.nbPerSubject[s.id] ?? cur.nbDefaultMin}
          step={5}
          suffix="min"
          onChange={(v) => set({ nbPerSubject: { ...cur.nbPerSubject, [s.id]: v } })}
        />
      ))}
      <label className="field inline">
        <span>Nachbereitung abends bis</span>
        <TimeInput label="Abendgrenze" value={cur.eveningLimit} onChange={(v) => set({ eveningLimit: v })} />
      </label>
      <SaveBar dirty={dirty} save={save} />
    </Section>
  );
}

function SubjectsSection() {
  const { state, run } = useStore();
  const [d, setD] = useState<Subject[] | null>(null);
  const cur = d ?? state.subjects;
  const set = (id: string, p: Partial<Subject>) => setD(cur.map((s) => (s.id === id ? { ...s, ...p } : s)));
  return (
    <Section title="Fächer: Priorität & Gewichte">
      <p className="muted small">
        Gewicht = Grundanteil am Bedarf. Aufwand = geschätzte Lernstunden von 0 % bis „prüfungsreif“ (steuert die Prognose).
      </p>
      <table className="hours">
        <thead>
          <tr>
            <th>Fach</th>
            <th>Prio</th>
            <th>Gewicht</th>
            <th>Aufwand (h)</th>
          </tr>
        </thead>
        <tbody>
          {[...cur].sort((a, b) => a.prio - b.prio).map((s) => (
            <tr key={s.id}>
              <td>
                <SubjectTag subject={s} small />
              </td>
              <td>
                <input type="number" aria-label={`Priorität ${s.name}`} min={1} max={9} value={s.prio} onChange={(e) => set(s.id, { prio: Number(e.target.value) })} />
              </td>
              <td>
                <input type="number" aria-label={`Gewicht ${s.name}`} min={0.05} max={3} step={0.05} value={s.weight} onChange={(e) => set(s.id, { weight: Number(e.target.value) })} />
              </td>
              <td>
                <input type="number" aria-label={`Aufwand ${s.name}`} min={5} max={300} step={1} value={s.effortHours} onChange={(e) => set(s.id, { effortHours: Number(e.target.value) })} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {d && (
        <div className="sheet-actions">
          <button
            className="btn primary"
            onClick={() => {
              run((s, c) => updateSubjects(s, d, c));
              setD(null);
            }}
          >
            Speichern & neu planen
          </button>
        </div>
      )}
    </Section>
  );
}

function RulesSection() {
  const [cur, set, dirty, save] = useSettingsDraft();
  return (
    <Section title="Planungsregeln">
      <Num label="Endspurt-Tage vor einer Prüfung" value={cur.finalDays} min={1} max={5} onChange={(v) => set({ finalDays: v })} />
      <Num label="Anteil des Prüfungsfachs im Endspurt" value={Math.round(cur.finalShare * 100)} step={5} min={50} max={100} suffix="%" onChange={(v) => set({ finalShare: v / 100 })} />
      <Num label="Höchstens Tage ohne ein Fach" value={cur.maxGapDays} min={2} max={10} onChange={(v) => set({ maxGapDays: v })} />
      <Num label="Höchstens Fächer pro Tag" value={cur.maxSubjectsPerDay} min={1} max={5} onChange={(v) => set({ maxSubjectsPerDay: v })} />
      <Num label="Zielstand am Prüfungstag" value={Math.round(cur.targetReadiness * 100)} step={5} min={50} max={100} suffix="%" onChange={(v) => set({ targetReadiness: v / 100 })} />
      <Num label="Anteil Verständnis am Stand" value={Math.round(cur.mixVerstaendnis * 100)} step={10} min={0} max={100} suffix="%" onChange={(v) => set({ mixVerstaendnis: v / 100 })} />
      <Num label="Halbwertszeit älterer Bewertungen" value={cur.halfLifeDays} min={1} max={60} suffix="Tage" onChange={(v) => set({ halfLifeDays: v })} />
      <SaveBar dirty={dirty} save={save} />
    </Section>
  );
}

function EventsSection() {
  const { state, run } = useStore();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [start, setStart] = useState(600);
  const [end, setEnd] = useState(720);
  const [subjectId, setSubjectId] = useState<string>('');
  const [kind, setKind] = useState<EventKind>('vorlesung');
  const events = [...state.events].sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1));
  return (
    <Section title={`Termine (${events.length})`}>
      <ul className="plain event-list">
        {events.map((e) => (
          <li key={e.id} className="row">
            <span className="small">{fmtDay(e.date)} {fmtTime(e.start)}–{fmtTime(e.end)}</span>
            <span>{e.title}</span>
            <span className="badge outline">{EVENT_KIND_LABEL[e.kind]}</span>
            <button
              className="icon-btn push"
              aria-label={`${e.title} löschen`}
              onClick={() => confirm(`„${e.title}“ am ${fmtDay(e.date)} löschen?`) && run((s, c) => deleteEvent(s, e.id, c))}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      <h3>Termin hinzufügen</h3>
      <div className="row wrap">
        <input type="text" aria-label="Titel" placeholder="Titel" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input type="date" aria-label="Datum" value={date} onChange={(e) => setDate(e.target.value)} />
        <TimeInput label="von" value={start} onChange={setStart} />
        <TimeInput label="bis" value={end} onChange={setEnd} />
        <select aria-label="Fach" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
          <option value="">kein Lernfach</option>
          {state.subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select aria-label="Art" value={kind} onChange={(e) => setKind(e.target.value as EventKind)}>
          {(Object.keys(EVENT_KIND_LABEL) as EventKind[]).map((k) => (
            <option key={k} value={k}>
              {EVENT_KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <button
          className="btn small"
          disabled={!title || !date || end <= start}
          onClick={() => {
            const ev: CalEvent = {
              id: newId('e'),
              title,
              date,
              start,
              end,
              subjectId: subjectId || null,
              kind,
              source: 'manuell',
              nachbereitung: !!subjectId && (kind === 'vorlesung' || kind === 'uebung'),
              studyMin: kind === 'lerntermin' && subjectId ? end - start : undefined,
            };
            run((s, c) => addEvents(s, [ev], c, `Termin ${title}`));
            setTitle('');
          }}
        >
          Hinzufügen
        </button>
      </div>
    </Section>
  );
}

function IcsSection() {
  const { state, run } = useStore();
  const [cands, setCands] = useState<(IcsCandidate & { pick: boolean; asExam: boolean })[] | null>(null);
  const [err, setErr] = useState('');

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr('');
    try {
      const list = parseIcs(await f.text(), state.settings.planStart, lastExamDate(state) > '2027-02-13' ? lastExamDate(state) : '2027-02-13');
      const exists = (c: IcsCandidate) => state.events.some((e) => e.date === c.date && e.start === c.start && e.title === c.title);
      setCands(list.map((c) => ({ ...c, pick: !c.allDay && !exists(c) && c.kind !== 'pruefung', asExam: c.kind === 'pruefung' && !!c.subjectId })));
    } catch (e) {
      setErr('Die Datei konnte nicht gelesen werden: ' + (e as Error).message);
    }
  };

  const doImport = () => {
    if (!cands) return;
    const events: CalEvent[] = cands
      .filter((c) => c.pick && c.kind !== 'pruefung')
      .map((c) => ({
        id: newId('ics'),
        title: c.title,
        date: c.date,
        start: c.start,
        end: c.end,
        subjectId: c.subjectId,
        kind: c.kind as EventKind,
        source: 'ics',
        nachbereitung: !!c.subjectId && (c.kind === 'vorlesung' || c.kind === 'uebung'),
        studyMin: c.kind === 'lerntermin' && c.subjectId ? c.end - c.start : undefined,
      }));
    const examUpdates = cands.filter((c) => c.asExam && c.subjectId);
    run((s, c) => {
      let res = addEvents(s, events, c, `${events.length} Termine importiert`);
      for (const ex of examUpdates) {
        const old = res.state.exams.find((e) => e.subjectId === ex.subjectId);
        if (old) res = updateExam(res.state, { ...old, date: ex.date, start: ex.start, durationMin: Math.max(10, ex.end - ex.start), tentative: false }, c);
      }
      return res;
    });
    setCands(null);
  };

  return (
    <Section title="Kalender importieren (ICS)">
      <p className="muted small">
        Exportiere deinen HSG-Kalender als .ics-Datei und wähle sie hier aus. Du siehst vorher eine Vorschau. Doppelte Termine werden nicht
        vorausgewählt. Prüfungstermine (z. B. Soziologie mündlich) kannst du direkt übernehmen.
      </p>
      <input type="file" accept=".ics,text/calendar" onChange={(e) => onFile(e.target.files?.[0])} />
      {err && <p className="error">{err}</p>}
      {cands && (
        <>
          <p className="small">{cands.length} Termine gefunden.</p>
          <ul className="plain ics-list">
            {cands.map((c, i) => {
              const upd = (p: Partial<(typeof cands)[number]>) => setCands(cands.map((x, j) => (j === i ? { ...x, ...p } : x)));
              return (
                <li key={c.key} className="row wrap">
                  {c.kind === 'pruefung' ? (
                    <label className="check-label">
                      <input type="checkbox" checked={c.asExam} disabled={!c.subjectId} onChange={(e) => upd({ asExam: e.target.checked })} /> als Prüfungstermin
                    </label>
                  ) : (
                    <input type="checkbox" aria-label="importieren" checked={c.pick} onChange={(e) => upd({ pick: e.target.checked })} />
                  )}
                  <span className="small">
                    {fmtDay(c.date)} {c.allDay ? 'ganztägig' : `${fmtTime(c.start)}–${fmtTime(c.end)}`}
                  </span>
                  <span>{c.title}</span>
                  <select aria-label="Fach" value={c.subjectId ?? ''} onChange={(e) => upd({ subjectId: e.target.value || null })}>
                    <option value="">kein Lernfach</option>
                    {state.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  {c.kind !== 'pruefung' && (
                    <select aria-label="Art" value={c.kind} onChange={(e) => upd({ kind: e.target.value as EventKind })}>
                      {(Object.keys(EVENT_KIND_LABEL) as EventKind[]).map((k) => (
                        <option key={k} value={k}>
                          {EVENT_KIND_LABEL[k]}
                        </option>
                      ))}
                    </select>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="sheet-actions">
            <button className="btn ghost" onClick={() => setCands(null)}>
              Abbrechen
            </button>
            <button className="btn primary" onClick={doImport}>
              Importieren & neu planen
            </button>
          </div>
        </>
      )}
    </Section>
  );
}

function DataSection() {
  const { state, run, replace } = useStore();
  const [msg, setMsg] = useState('');
  const download = () => {
    const blob = new Blob([exportJson(state)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `lernplan-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const onImport = async (f: File | undefined) => {
    if (!f) return;
    try {
      const s = importJson(await f.text());
      if (!confirm('Backup laden? Die aktuellen Daten auf diesem Gerät werden ersetzt.')) return;
      replace(s, { title: 'Backup geladen', lines: [`${s.sessions.length} Sessions, ${s.blocks.length} Blöcke`] });
      setMsg('Backup geladen.');
    } catch (e) {
      setMsg('Backup ungültig: ' + (e as Error).message);
    }
  };
  return (
    <Section title="Daten & Backup">
      <p className="muted small">
        Alle Daten liegen nur auf diesem Gerät{TEST_MODE ? ' (Testmodus: getrennter Speicher)' : ''}. Exportiere regelmäßig ein Backup.
      </p>
      <div className="row wrap">
        <button className="btn" onClick={download}>
          Backup exportieren (JSON)
        </button>
        <label className="btn">
          Backup importieren
          <input type="file" accept="application/json,.json" hidden onChange={(e) => onImport(e.target.files?.[0])} />
        </label>
        <button className="btn" onClick={() => run(forceReplan)}>
          Plan neu berechnen
        </button>
        <button
          className="btn ghost danger"
          onClick={() => {
            if (confirm('Wirklich alles zurücksetzen? Logbuch, Bewertungen und Einstellungen gehen verloren (vorher Backup exportieren).'))
              replace(createSeedState());
          }}
        >
          Alles zurücksetzen
        </button>
      </div>
      {msg && <p className="small">{msg}</p>}
    </Section>
  );
}
