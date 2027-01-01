import { OPERATOR } from '../lib/legal';

/** Impressum (legal notice) as required by § 5 DDG. Details come from src/lib/legal.ts. */
export default function Impressum() {
  const o = OPERATOR;
  return (
    <main className="screen"><div className="measure prose">
      <h1 className="brand">Impressum</h1>
      <p><a href="/">← Back to Tanken</a></p>

      <h2>Angaben gemäß § 5 DDG</h2>
      <p>{o.business}<br />{o.name}<br />{o.street}<br />{o.city}<br />{o.country}</p>

      <h2>Kontakt</h2>
      <p>E-Mail: <a href={`mailto:${o.email}`}>{o.email}</a></p>

      <h2>Verbraucherstreitbeilegung</h2>
      <p>Wir sind nicht bereit oder verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.</p>

      <h2>Haftung für Inhalte</h2>
      <p>Die Kraftstoffpreise stammen von der Markttransparenzstelle für Kraftstoffe (MTS-K) über Tankerkönig und werden ohne
        Gewähr angezeigt. Maßgeblich ist der Preis an der Zapfsäule.</p>

      <p className="muted small"><a href="/about">About</a> · <a href="/privacy">Privacy / Datenschutz</a></p>
    </div></main>
  );
}
