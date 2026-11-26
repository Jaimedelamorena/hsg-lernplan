import { useEffect, type ReactNode } from 'react';
import { diffDays } from '../domain/dates';
import type { AppState, Block, DateStr, Subject } from '../domain/types';
import { len } from '../planner/intervals';

export function subjectById(state: AppState, id: string | null | undefined): Subject | undefined {
  return state.subjects.find((s) => s.id === id);
}

/** CSS-Farbe eines Fachs (mit Dunkelmodus-Variante aus styles.css) */
export function subjectColor(id: string | null | undefined): string {
  return id ? `var(--c-${id}, var(--muted))` : 'var(--muted)';
}

export function SubjectTag({ subject, small }: { subject?: Subject; small?: boolean }) {
  if (!subject) return <span className="tag muted">Ohne Fach</span>;
  return (
    <span className={`tag${small ? ' small' : ''}`}>
      <span className="dot" style={{ background: subjectColor(subject.id) }} aria-hidden />
      {subject.name}
    </span>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen">
            ✕
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Slider({
  label,
  hint,
  value,
  onChange,
  low,
  high,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (v: number) => void;
  low?: string;
  high?: string;
}) {
  return (
    <label className="slider">
      <span className="slider-top">
        <span>
          <strong>{label}</strong>
          {hint && <span className="hint"> {hint}</span>}
        </span>
        <span className="slider-value">{value}</span>
      </span>
      <input type="range" min={0} max={10} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      {(low || high) && (
        <span className="slider-scale">
          <span>{low}</span>
          <span>{high}</span>
        </span>
      )}
    </label>
  );
}

export function Seg<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function plannedMinutes(blocks: Block[], pred: (b: Block) => boolean): number {
  return blocks.filter(pred).reduce((a, b) => a + len(b), 0);
}

export function countdownText(today: DateStr, date: DateStr): string {
  const n = diffDays(today, date);
  if (n === 0) return 'heute';
  if (n === 1) return 'morgen';
  if (n < 0) return 'vorbei';
  return `in ${n} Tagen`;
}

export function pct(r: number): number {
  return Math.round(r * 100);
}
