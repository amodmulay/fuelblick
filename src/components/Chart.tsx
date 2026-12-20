import Kiesel from './Kiesel';
import { fuelLabel, Price, type Fuel, type HistoryPoint } from '../lib/api';

/** Fixed-height trend area: minimal step chart of one station's price history. */
export default function Chart({ history, fuel }: { history: HistoryPoint[] | null; fuel: Fuel }) {
  const pts = (history ?? []).filter((h) => h[fuel] != null).map((h) => ({ t: new Date(h.ts).getTime(), v: h[fuel] as number }));
  const W = 300, H = 80, P = 6;
  let body;
  if (pts.length < 2) {
    body = (
      <div className="trend-empty">
        <Kiesel mood="thinking" className="trend-kiesel" />
        <p className="muted small">{history ? 'Trend builds up as prices change' : 'Loading trend…'}</p>
      </div>
    );
  } else {
    const t0 = pts[0].t, t1 = Date.now(), lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v));
    const x = (t: number) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
    const y = (v: number) => (hi === lo ? H / 2 : P + (1 - (v - lo) / (hi - lo)) * (H - 2 * P));
    let d = `M${x(pts[0].t).toFixed(1)} ${y(pts[0].v).toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) d += `H${x(pts[i].t).toFixed(1)}V${y(pts[i].v).toFixed(1)}`;
    d += `H${x(t1).toFixed(1)}`;
    body = (
      <>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="trend-svg" role="img" aria-label={`${fuelLabel(fuel)} price trend, last 30 days`}>
          <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
        <div className="trend-axis small muted"><span>30 d ago</span><span>low <Price v={lo} /> · high <Price v={hi} /></span><span>now</span></div>
      </>
    );
  }
  return (
    <section className="trend" aria-label="Price trend">
      <div className="label">Trend · {fuelLabel(fuel)}</div>
      {body}
    </section>
  );
}
