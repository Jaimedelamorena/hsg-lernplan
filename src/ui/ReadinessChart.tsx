import { useMemo, useRef, useState } from 'react';
import { addDays, diffDays, fmtDay, fmtShort } from '../domain/dates';
import { lastExamDate } from '../planner/planner';
import { ratingHistory, type RatingPoint } from '../planner/readiness';
import { useStore } from '../store/StoreContext';
import { pct, subjectColor, SubjectTag } from './common';

const W = 640;
const H = 240;
const M = { l: 36, r: 64, t: 12, b: 26 };

export function ReadinessChart() {
  const { state, clock } = useStore();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [hover, setHover] = useState<string | null>(null);
  const [asTable, setAsTable] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  const series = useMemo(
    () => state.subjects.map((s) => ({ s, pts: ratingHistory(state, s.id) })).filter((x) => x.pts.length > 0),
    [state],
  );
  const allDates = series.flatMap((x) => x.pts.map((p) => p.date));
  if (series.length === 0) return <div className="card empty">Noch keine Bewertungen.</div>;

  const start = [...allDates, state.settings.planStart].sort()[0];
  const end = [lastExamDate(state), clock.today].sort().pop()!;
  const span = Math.max(1, diffDays(start, end));
  const x = (d: string) => M.l + (diffDays(start, d) / span) * (W - M.l - M.r);
  const y = (r: number) => M.t + (1 - r) * (H - M.t - M.b);
  const visible = series.filter((x) => !hidden.has(x.s.id));
  const at = (pts: RatingPoint[], d: string) => [...pts].filter((p) => p.date <= d).pop();

  const onMove = (e: React.PointerEvent) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * W;
    const frac = Math.min(1, Math.max(0, (vx - M.l) / (W - M.l - M.r)));
    setHover(addDays(start, Math.round(frac * span)));
  };

  // X-Achse: Monatsanfänge
  const ticks: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) if (d.endsWith('-01')) ticks.push(d);
  if (!ticks.length || diffDays(start, ticks[0]) > 10) ticks.unshift(start);

  const toggle = (id: string) => {
    const n = new Set(hidden);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setHidden(n);
  };

  return (
    <div className="card chart-card">
      <div className="chart-head">
        <div className="chips" role="group" aria-label="Fächer ein- und ausblenden">
          {series.map(({ s }) => (
            <button
              key={s.id}
              className={`chip btn-chip${hidden.has(s.id) ? '' : ' on'}`}
              aria-pressed={!hidden.has(s.id)}
              onClick={() => toggle(s.id)}
            >
              <SubjectTag subject={s} small />
            </button>
          ))}
        </div>
        <button className="btn small ghost" onClick={() => setAsTable(!asTable)}>
          {asTable ? 'Als Diagramm' : 'Als Tabelle'}
        </button>
      </div>

      {asTable ? (
        <table className="hours">
          <thead>
            <tr>
              <th>Fach</th>
              <th>Datum</th>
              <th>Verständnis</th>
              <th>Abdeckung</th>
              <th>Ertrag</th>
              <th>Stand</th>
            </tr>
          </thead>
          <tbody>
            {visible.flatMap(({ s, pts }) =>
              pts
                .slice(-6)
                .reverse()
                .map((p, i) => (
                  <tr key={s.id + i}>
                    <td>{i === 0 ? <SubjectTag subject={s} small /> : ''}</td>
                    <td>{p.initial ? `${fmtShort(p.date)} (Start)` : fmtShort(p.date)}</td>
                    <td>{p.verstaendnis}</td>
                    <td>{p.abdeckung}</td>
                    <td>{p.initial ? '–' : p.ertrag}</td>
                    <td>{pct(p.readiness)} %</td>
                  </tr>
                )),
            )}
          </tbody>
        </table>
      ) : (
        <div className="chart-wrap">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="chart"
            role="img"
            aria-label="Vorbereitungsstand je Fach über die Zeit"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((v) => (
              <g key={v}>
                <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'axis' : 'grid'} />
                <text x={M.l - 6} y={y(v) + 4} className="tick" textAnchor="end">
                  {v * 100}%
                </text>
              </g>
            ))}
            {ticks.map((d) => (
              <text key={d} x={x(d)} y={H - 8} className="tick" textAnchor="middle">
                {fmtShort(d)}
              </text>
            ))}
            {clock.today >= start && clock.today <= end && (
              <g>
                <line x1={x(clock.today)} x2={x(clock.today)} y1={M.t} y2={H - M.b} className="today-line" />
                <text x={x(clock.today) + 4} y={M.t + 10} className="tick">
                  heute
                </text>
              </g>
            )}
            {visible.map(({ s, pts }) => {
              const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.date).toFixed(1)},${y(p.readiness).toFixed(1)}`).join(' ');
              const last = pts[pts.length - 1];
              const lx = Math.max(x(last.date), M.l);
              return (
                <g key={s.id}>
                  <path d={path} fill="none" stroke={subjectColor(s.id)} strokeWidth={2} strokeLinejoin="round" />
                  <circle cx={lx} cy={y(last.readiness)} r={4} fill={subjectColor(s.id)} className="ring" />
                  {visible.length <= 4 && (
                    <text x={lx + 8} y={y(last.readiness) + 4} className="dlabel">
                      {s.name}
                    </text>
                  )}
                </g>
              );
            })}
            {hover && (
              <line x1={x(hover)} x2={x(hover)} y1={M.t} y2={H - M.b} className="crosshair" />
            )}
          </svg>
          {hover && (
            <div className="tooltip" style={{ left: `${(x(hover) / W) * 100}%` }}>
              <strong>{fmtDay(hover)}</strong>
              {visible.map(({ s, pts }) => {
                const p = at(pts, hover);
                return p ? (
                  <span key={s.id}>
                    <span className="dot" style={{ background: subjectColor(s.id) }} /> {s.name}: {pct(p.readiness)} %
                  </span>
                ) : null;
              })}
            </div>
          )}
        </div>
      )}
      <p className="muted small">
        Stand = 50 % Verständnis + 50 % Abdeckung, neuere und ertragreiche Sessions zählen stärker.
      </p>
    </div>
  );
}
