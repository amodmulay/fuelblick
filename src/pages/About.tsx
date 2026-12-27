/** About and data sources. Holds the licence attributions (Tankerkönig CC BY 4.0, OpenStreetMap ODbL). */
export default function About() {
  return (
    <main className="screen"><div className="measure prose">
      <h1 className="brand">About Tanken</h1>
      <p><a href="/">← Back to Tanken</a></p>
      <p>Tanken shows current fuel prices for your preferred station and the stations around it, with a price trend
        recorded on your device. It is free to use.</p>

      <h2>Data sources and licences</h2>
      <p>Preise: <a href="https://creativecommons.tankerkoenig.de" target="_blank" rel="noopener noreferrer">Tankerkönig</a> (MTS-K),{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.
        The data comes from the Markttransparenzstelle für Kraftstoffe of the Bundeskartellamt. Tanken only reformats it
        (rounding, sorting, distance) and does not change prices. All prices without guarantee; the price at the pump applies.</p>
      <p>Amenity data: © OpenStreetMap contributors, ODbL. Taken from a Geofabrik extract of Germany and stored in our database.</p>
      <p>Charging prices (Electricity): ad-hoc prices that charging operators publish under the EU AFIR rules, collected and republished by{' '}
        <a href="https://www.mobidata-bw.de" target="_blank" rel="noopener noreferrer">MobiData BW</a> (Open Charge Point Database). Only sources with an open
        licence are used (CC0 or CC BY 4.0), among them Eco-Movement and EnBW (CC BY 4.0). Prices are shown as published, including VAT, without guarantee.</p>
      <p>Parking: car parks © OpenStreetMap contributors,{' '}
        <a href="https://overturemaps.org" target="_blank" rel="noopener noreferrer">Overture Maps Foundation</a>, ODbL, stored in our database. Live free spaces come from cities and operators, collected by{' '}
        <a href="https://www.mobidata-bw.de/dataset/gebuendelte-parkdaten-bw" target="_blank" rel="noopener noreferrer">MobiData BW</a>{' '}
        (<a href="https://www.govdata.de/dl-de/by-2-0" target="_blank" rel="noopener noreferrer">Datenlizenz Deutschland – Namensnennung – 2.0</a> or CC BY 4.0).
        The providers are named below each list. Tanken combines both sources and hides occupancy older than 30 minutes. Without guarantee; the signs on site apply.</p>
      <p>Place search: <a href="https://locationiq.com/?ref=link-back" target="_blank" rel="noopener noreferrer">Search by LocationIQ.com</a>,{' '}
        <a href="https://photon.komoot.io" target="_blank" rel="noopener noreferrer">Photon</a> (komoot) and{' '}
        <a href="https://nominatim.openstreetmap.org" target="_blank" rel="noopener noreferrer">Nominatim</a>,
        data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>, ODbL.</p>
      <p>Font: Literata, SIL Open Font License, served from this site.</p>

      <p className="muted small"><a href="/impressum">Impressum</a> · <a href="/privacy">Privacy / Datenschutz</a></p>
    </div></main>
  );
}
