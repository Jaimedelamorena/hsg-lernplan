import { useState } from 'react';
import { fmtDay, fmtTime } from '../domain/dates';
import type { Block, CalEvent, DateStr, Session } from '../domain/types';
import { BLOCK_TYPE_LABEL } from '../domain/types';
import { len } from '../planner/intervals';
import { lastRatings } from '../planner/readiness';
import {
  deleteSession,
  logSession,
  rateBlock,
  type RatingInput,
  unrateBlock,
  updateSession,
} from '../store/actions';
import { useStore } from '../store/StoreContext';
import { Sheet, Slider, subjectById, SubjectTag } from './common';

export type RatingTarget =
  | { type: 'block'; block: Block }
  | { type: 'event'; event: CalEvent }
  | { type: 'free'; date: DateStr }
  | { type: 'session'; session: Session };

export function RatingSheet({ target, onClose }: { target: RatingTarget; onClose: () => void }) {
  const { state, run } = useStore();

  const existing: Session | undefined =
    target.type === 'session'
      ? target.session
      : target.type === 'block' && target.block.sessionId
        ? state.sessions.find((s) => s.id === target.block.sessionId)
        : target.type === 'event'
          ? state.sessions.find((s) => s.eventId === target.event.id)
          : undefined;

  const initialSubject =
    target.type === 'block'
      ? target.block.subjectId
      : target.type === 'event'
        ? target.event.subjectId!
        : target.type === 'session'
          ? target.session.subjectId
          : state.subjects[0].id;
  const [subjectId, setSubjectId] = useState(initialSubject);
  const last = lastRatings(state, subjectId);
  const plannedMin =
    target.type === 'block' ? len(target.block) : target.type === 'event' ? (target.event.studyMin ?? 60) : 90;

  const [ertrag, setErtrag] = useState(existing?.ertrag ?? 6);
  const [verstaendnis, setVerstaendnis] = useState(existing?.verstaendnis ?? last.verstaendnis);
  const [abdeckung, setAbdeckung] = useState(existing?.abdeckung ?? last.abdeckung);
  const [durationMin, setDurationMin] = useState(existing?.durationMin ?? plannedMin);
  const [notes, setNotes] = useState(existing?.notes ?? '');

  const subject = subjectById(state, subjectId);
  const input: RatingInput = { ertrag, verstaendnis, abdeckung, durationMin, notes };

  const save = () => {
    if (target.type === 'block') run((s, c) => rateBlock(s, target.block.id, input, c));
    else if (existing) run((s, c) => updateSession(s, existing.id, input, c));
    else if (target.type === 'event') run((s, c) => logSession(s, subjectId, target.event.date, input, c, target.event.id));
    else if (target.type === 'free') run((s, c) => logSession(s, subjectId, target.date, input, c));
    onClose();
  };

  const remove = () => {
    if (target.type === 'block' && target.block.status === 'erledigt') run((s, c) => unrateBlock(s, target.block.id, c));
    else if (existing && confirm('Diesen Logbuch-Eintrag löschen?')) run((s, c) => deleteSession(s, existing.id, c));
    else return;
    onClose();
  };

  let title = 'Session bewerten';
  let sub = '';
  if (target.type === 'block') {
    const b = target.block;
    sub = `${fmtDay(b.date)} · ${fmtTime(b.start)}–${fmtTime(b.end)} · ${BLOCK_TYPE_LABEL[b.type]}`;
  } else if (target.type === 'event') {
    title = 'Kurstag eintragen';
    sub = `${target.event.title} · ${fmtDay(target.event.date)}`;
  } else if (target.type === 'free') {
    title = 'Session eintragen';
    sub = `Ungeplante Lernzeit am ${fmtDay(target.date)}`;
  } else {
    title = 'Eintrag bearbeiten';
    sub = fmtDay(target.session.date);
  }

  return (
    <Sheet title={title} onClose={onClose}>
      <p className="sheet-sub">
        {target.type !== 'free' && <SubjectTag subject={subject} />} {sub}
      </p>
      {target.type === 'free' && (
        <label className="field">
          <span>Fach</span>
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            {state.subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Slider label="Wie viel habe ich gelernt?" hint="Ertrag dieser Session" value={ertrag} onChange={setErtrag} low="nichts" high="sehr viel" />
      <Slider
        label="Wie gut kann ich das jetzt?"
        hint={`Verständnis in ${subject?.name ?? 'diesem Fach'}`}
        value={verstaendnis}
        onChange={setVerstaendnis}
        low="gar nicht"
        high="sicher"
      />
      <Slider
        label="Wie viel vom Fach ist durchgearbeitet?"
        hint="Stoffabdeckung insgesamt"
        value={abdeckung}
        onChange={setAbdeckung}
        low="0 %"
        high="alles"
      />
      <label className="field">
        <span>Tatsächliche Dauer</span>
        <span className="stepper">
          <button type="button" onClick={() => setDurationMin(Math.max(0, durationMin - 15))} aria-label="15 Minuten weniger">
            −
          </button>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={5}
            value={durationMin}
            onChange={(e) => setDurationMin(Math.max(0, Number(e.target.value) || 0))}
          />
          <span className="unit">min</span>
          <button type="button" onClick={() => setDurationMin(durationMin + 15)} aria-label="15 Minuten mehr">
            +
          </button>
        </span>
      </label>
      <label className="field">
        <span>Themen (optional)</span>
        <input type="text" placeholder="z. B. Kap. 4 Elastizitäten" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div className="sheet-actions">
        {(existing || (target.type === 'block' && target.block.status === 'erledigt')) && (
          <button className="btn ghost danger" onClick={remove}>
            {target.type === 'block' ? 'Haken entfernen' : 'Löschen'}
          </button>
        )}
        <button className="btn primary" onClick={save}>
          Speichern & neu planen
        </button>
      </div>
    </Sheet>
  );
}
