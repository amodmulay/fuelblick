import { useState } from 'react';

// Shown while the first price request is in flight (and as the lazy-route fallback).
// The mascot is a PLACEHOLDER: a plain pebble (concept "Kiesel") until Amod picks the final shared mascot.
const TIPS = [
  'Smooth acceleration and early gear changes use less fuel.',
  'Correct tyre pressure lowers fuel use and wear.',
  'Roof racks add drag. Take them off when you do not need them.',
  'Compare the price per litre, not only the nearest station.',
  'Switching off the engine at long stops saves fuel.',
];

export function Mascot({ className = '' }: { className?: string }) {
  return (
    <svg className={`mascot ${className}`} viewBox="0 0 64 64" aria-hidden="true" focusable="false" data-placeholder="kiesel">
      <path d="M32 11c11.5 0 21 7.6 21 19.2S43.6 53 32 53 11 45.2 11 34.2 20.5 11 32 11z" fill="currentColor" />
      <circle cx="25" cy="32" r="2.8" fill="var(--bg)" />
      <circle cx="39" cy="32" r="2.8" fill="var(--bg)" />
    </svg>
  );
}

export default function Loading() {
  const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]);
  return (
    <section className="loading" role="status" aria-live="polite">
      <span className="loading-label mono muted">Loading prices…</span>
      <div className="loading-mascot"><Mascot className="mascot-bounce" /></div>

      {/* Skeleton of the hero and list, same layout as the real screen, so nothing jumps when data arrives. */}
      <div className="skel skel-hero" />
      <div className="skel skel-line w60" />
      <div className="skel skel-line w40" />
      <div className="loading-list">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skel-row">
            <div className="skel-stack"><div className="skel skel-line w70" /><div className="skel skel-line w45" /></div>
            <div className="skel skel-line w20" />
          </div>
        ))}
      </div>

      <p className="loading-tip muted small"><span className="mono">Tip</span> · {tip}</p>
    </section>
  );
}
