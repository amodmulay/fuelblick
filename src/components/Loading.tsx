// Shown while the first price request is in flight (and as the lazy-route fallback).
// The mascot is a PLACEHOLDER pebble (concept "Kiesel") until the final shared mascot asset is in the repo.
export function Mascot({ className = '' }: { className?: string }) {
  return (
    <svg className={`mascot ${className}`} viewBox="0 0 64 64" aria-hidden="true" focusable="false" data-placeholder="kiesel">
      <path d="M32 11c11.5 0 21 7.6 21 19.2S43.6 53 32 53 11 45.2 11 34.2 20.5 11 32 11z" fill="currentColor" />
      <circle cx="25" cy="32" r="2.8" fill="var(--bg)" />
      <circle cx="39" cy="32" r="2.8" fill="var(--bg)" />
    </svg>
  );
}

// Same layout as before the mascot change: the old "Loading prices…" line, with the mascot above it.
export default function Loading({ what = 'prices' }: { what?: string }) {
  return (
    <section className="loading" role="status" aria-live="polite">
      <div className="loading-mascot"><Mascot className="mascot-bounce" /></div>
      <p className="muted">Loading {what}…</p>
    </section>
  );
}
