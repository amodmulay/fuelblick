/** The mascot: a pebble. Ink body and paper face follow the theme; expressions come from the face only. */
export type Mood = 'content' | 'happy' | 'thinking';

const BODY = 'M16 64C8 40 30 16 62 15c32-1 52 21 48 45-4 22-24 32-52 30-28-2-36-10-42-26z';

export default function Kiesel({ mood = 'content', className, label }: { mood?: Mood; className: string; label?: string }) {
  return (
    <svg className={className} viewBox="0 0 124 100" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <path d={BODY} fill="var(--text)" />
      <g stroke="var(--bg)" strokeWidth="5" strokeLinecap="round" fill="none">
        {mood === 'happy' ? <path d="M43 53q7-10 14 0M67 53q7-10 14 0" /> : mood === 'thinking' ? (<>
          <path d="M55 45h.01M79 45h.01" strokeWidth="11" />
          <path d="M57 66h11" />
        </>) : (<>
          <path d="M50 50h.01M74 50h.01" strokeWidth="12" />
          <path d="M55 64q7 6 14 0" />
        </>)}
      </g>
    </svg>
  );
}
