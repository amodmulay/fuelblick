import type { AmenityKey, Tag } from '../lib/amenities';

// Small monochrome line icons (16 px grid, currentColor), drawn here so nothing is fetched and the PWA stays offline-capable.
const PATH: Record<AmenityKey, string> = {
  shop: 'M2.5 6h11l-1 7.5h-9zM5.5 6V4.5a2.5 2.5 0 015 0V6',
  carwash: 'M8 2.5s4 4.2 4 7a4 4 0 01-8 0c0-2.8 4-7 4-7z',
  cafe: 'M3 6h8v4a3 3 0 01-3 3H6a3 3 0 01-3-3zM11 7h1.5a1.5 1.5 0 010 3H11M5 2.5v1.5M8 2.5v1.5',
  toilets: 'M5 3a1 1 0 100 .01M3.5 13V8a1.5 1.5 0 013 0v5M11 3a1 1 0 100 .01M9.5 13V8.5h3V13M9.5 8.5L11 5l1.5 3.5',
  ev: 'M9 1.5L4 9h4l-1 5.5L12 7H8z',
  food: 'M5 2v4.5a1.5 1.5 0 003 0V2M6.5 6.5V14M11.5 14V2c-1.5 1-2 3-2 5h2',
};

/** Ink-coloured icons (label as tooltip); a shop chain name (REWE To Go, Edeka ...) gets the same bordered chip as "Open". */
export function AmenityTags({ tags, hero }: { tags: Tag[]; hero?: boolean }) {
  if (!tags.length) return null;
  return (
    <span className={'amen' + (hero ? ' amen-hero' : '')}>
      {tags.map((t) => (
        <span key={t.key} className="amen-i" title={t.label} role="img" aria-label={t.label}>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATH[t.key]} /></svg>
        </span>
      ))}
      {tags.filter((t) => t.key === 'shop' && t.label !== 'Shop').map((t) => <span key="chain" className="tag amen-chain mono">{t.label}</span>)}
    </span>
  );
}
