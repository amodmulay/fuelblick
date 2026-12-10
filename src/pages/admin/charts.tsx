// Three small inline-SVG charts. Colour comes from the section's --accent; everything else from theme variables.
import { fmtInt } from './format';

export function LineChart({ title, labels, series }: { title: string; labels: string[]; series: { name: string; values: number[]; dashed?: boolean }[] }) {
  const W = 600, H = 160, P = 4;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const n = labels.length;
  const x = (i: number) => (n <= 1 ? W / 2 : P + (i * (W - 2 * P)) / (n - 1));
  const y = (v: number) => H - P - (v / max) * (H - 2 * P);
  const desc = series.map((s) => `${s.name}: total ${fmtInt(s.values.reduce((a, b) => a + b, 0))}, peak ${fmtInt(Math.max(0, ...s.values))}`).join('; ');
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${title}. ${desc}`}>
        <line x1={0} x2={W} y1={H - P} y2={H - P} className="axis" />
        {series.map((s, si) => (
          <polyline key={s.name} fill="none" vectorEffect="non-scaling-stroke"
            className={si === 0 ? 'line main' : 'line alt'} strokeDasharray={s.dashed ? '4 4' : undefined}
            points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
        ))}
      </svg>
      <figcaption className="chart-axis small muted">
        <span>{labels[0] ?? ''}</span>
        <span>{series.map((s, i) => <span key={s.name} className={'key ' + (i ? 'alt' : 'main')}>{s.name}</span>)} · max {fmtInt(max)}</span>
        <span>{labels[n - 1] ?? ''}</span>
      </figcaption>
    </figure>
  );
}

export function Bars({ title, items, fmt = fmtInt }: { title: string; items: { label: string; value: number }[]; fmt?: (n: number) => string }) {
  if (!items.length) return <p className="muted small">No data yet.</p>;
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="bars" aria-label={title}>
      {items.map((i) => (
        <li key={i.label} aria-label={`${i.label}: ${fmt(i.value)}`}>
          <span className="bar-label">{i.label}</span>
          <svg className="bar" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
            <rect x={0} y={0} width={(i.value / max) * 100} height={10} />
          </svg>
          <span className="bar-val">{fmt(i.value)}</span>
        </li>
      ))}
    </ul>
  );
}

export function Heatmap({ title, grid, rows, cols }: { title: string; grid: number[][]; rows: string[]; cols: string[] }) {
  const max = Math.max(1, ...grid.flat());
  const cw = 20, ch = 18, lw = 34, th = 14;
  return (
    <figure className="chart heat">
      <svg viewBox={`0 0 ${lw + cols.length * cw} ${th + rows.length * ch}`} role="img" aria-label={title}>
        {cols.map((c, j) => (j % 3 === 0 ? <text key={c} x={lw + j * cw + cw / 2} y={10} className="heat-t" textAnchor="middle">{c}</text> : null))}
        {grid.map((row, i) => (
          <g key={rows[i]}>
            <text x={0} y={th + i * ch + 13} className="heat-t">{rows[i]}</text>
            {row.map((v, j) => (
              <rect key={j} x={lw + j * cw + 1} y={th + i * ch + 1} width={cw - 2} height={ch - 2}
                className={v ? 'cell on' : 'cell'} fillOpacity={v ? 0.15 + 0.85 * (v / max) : 1}>
                <title>{`${rows[i]} ${cols[j]}:00, ${fmtInt(v)} events`}</title>
              </rect>
            ))}
          </g>
        ))}
      </svg>
    </figure>
  );
}
