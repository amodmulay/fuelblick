import { LEGAL_UPDATED, OPERATOR } from '../lib/legal';

// Privacy policy (Art. 13 GDPR, § 25 TDDDG). Must match what src/lib/analytics.ts, src/lib/api.tsx,
// api/track.ts and api/_lib/ingest.ts actually collect.
export default function Privacy() {
  const o = OPERATOR;
  return (
    <main className="screen"><div className="measure prose">
      <h1 className="brand">Privacy / Datenschutz</h1>
      <p><a href="/">← Back to Tanken</a></p>

      <h2>1. Controller</h2>
      <p>{o.name}, {o.street}, {o.city}, {o.country}. E-mail: <a href={`mailto:${o.email}`}>{o.email}</a>. See also the <a href="/impressum">Impressum</a>.</p>

      <h2>2. What stays on your device</h2>
      <p>Your settings (location, fuel type, preferred station, theme, stats level), the last prices and your price history are stored
        only in your browser's local storage. This is necessary to provide the app you asked for (§ 25 (2) no. 2 TDDDG). You can delete it
        by clearing the site data in your browser.</p>

      <h2>3. Loading the app and prices</h2>
      <p>The app is hosted by Vercel Inc. (USA). When you open it, Vercel processes your IP address and technical request data to deliver
        the site and protect it from abuse, and keeps them in short-lived server logs. Prices are fetched through our own server from
        Tankerkönig; your location is first rounded to a grid of about 5 km and your IP address is not passed on.
        Station amenities (such as shops or car washes) come from an OpenStreetMap extract stored in our own database; your rounded grid cell is only used to look them up there, and nothing is sent to OpenStreetMap.
        In Electricity mode, charging prices are fetched through our own server from MobiData BW in the same way: only your rounded grid cell is used and your IP address is not passed on.
        If you tap an address, Apple Maps (Apple devices) or Google Maps (all others) opens with that place as the destination; we do not pass on your location, and that provider's own privacy policy applies.
        To enforce a fair-use limit on price requests, a keyed hash of your IP address (not the address itself) is stored with
        Find parking works the same way: car parks come from our own database and free spaces from MobiData BW, asked only for your rounded grid cell.
        If you tap a car park, Google Maps opens with that car park as the destination; from then on Google LLC / Google Ireland Ltd. processes your data (such as your IP address and location) under its own{' '}
        <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">privacy policy</a>. Nothing is sent to Google before you tap.
        To enforce a fair-use limit on price and parking requests, a keyed hash of your IP address (not the address itself) is stored with
        Supabase Inc. in Frankfurt (EU) for at most one hour.
        Legal basis: Art. 6 (1) (b) and (f) GDPR (providing the service, secure operation).</p>
      <p>Price drop notifications (only if you turn them on in Settings): your browser creates a push address at its push service
        (for example Google, Apple or Mozilla). We store that address, its encryption keys, your preferred station and fuel type with
        Supabase Inc. in Frankfurt (EU), check that station's price every few minutes and send a notification through the push service
        when it falls. Turning notifications off deletes the entry; unused entries are deleted after 90 days.
        Legal basis: Art. 6 (1) (a) GDPR (your choice to turn them on).</p>

      <h2>4. Place search</h2>
      <p>Only if you type an address, postcode or city (in setup or as a parking destination), the text typed so far (from three characters on, while you type) is sent to our server,
        which passes it on to the search service LocationIQ (locationiq.com) to show suggestions. LocationIQ receives the text and the address of
        our server, not your IP address. We do not store or log the text. If that service does not answer, your browser asks Photon, run by komoot GmbH
        (Germany), directly instead; Photon then receives the text and your IP address. If you press Search and there is no suggestion, the text is
        sent to Nominatim, run by the OpenStreetMap Foundation (United Kingdom; adequacy decision of the EU), the same way. Using GPS instead sends
        nothing to them. Legal basis: Art. 6 (1) (b) GDPR.
        <a href="https://osmfoundation.org/wiki/Privacy_Policy" target="_blank" rel="noopener noreferrer">OSMF privacy policy</a>.</p>

      <h2>5. Usage statistics</h2>
      <p>Tanken is free. It relies on anonymous usage statistics to improve the app, build new features and fund itself through advertising.
        Advertisers only ever see aggregated numbers (for example how many people use the app in a region), never individual records.
        Before first use you choose one of two levels; you can switch at any time in settings.</p>
      <h3>Minimum</h3>
      <p>Nothing is stored on your device for statistics and no identifier is created. We count only: the app was opened, the level was
        chosen, a station price was shown (public station ID, brand, town, fuel type) and a list of nearby stations was shown (fuel type,
        number of stations), and the Electricity (charging prices) screen was shown (number of charging sites and how many had a price) and a parking list was shown (number of car parks and how many had live data), each with the time and page path. These records cannot be linked to each other or to you.
        If you are offered to install the app, we also count how often it was installed and how often "Not now" was chosen: a bare number with no identifier and no location.
        Legal basis: Art. 6 (1) (f) GDPR; our legitimate interest is measuring reach to improve and finance the free service.
        You can object at any time (section 8).</p>
      <h3>Maximum</h3>
      <p>In addition, a random ID is stored on your device, plus a session ID that changes after 30 minutes of inactivity, so we can count
        returning users. Then we also record setup steps, fuel, theme, Fuel/Electricity and level changes, going offline, taps on marked
        buttons, whether you used GPS or search (for a search only the length of the text and whether something was found).
        Legal basis: your consent, Art. 6 (1) (a) GDPR and § 25 (1) TDDDG. You can withdraw it at any time by switching to Minimum in
        settings; this deletes the ID and any unsent events from your device. Withdrawal does not affect processing before it.</p>
      <h3>Both levels</h3>
      <p>Our server adds country, region and city as estimated by Vercel from the connection, plus device type, operating system and browser
        family. We never store your IP address, your coordinates or anything you type. Events are stored with Supabase Inc. in Frankfurt (EU)
        and raw events are deleted after 13 months. No third-party analytics or advertising trackers are used, and data is not sold.</p>
      <h3>Error reports (both levels)</h3>
      <p>If the app or our servers hit an error, we store a technical error report so we can fix it: the error text, where it happened
        (page path and app version), your device type, operating system and browser family, and the time. No ID is created or stored on
        your device, and we never store your IP address, your coordinates or anything you type. Web addresses inside the error text are
        stored without their query part. Identical errors are merged into one entry with a counter. These reports are stored with
        Supabase Inc. in Frankfurt (EU) and deleted after 90 days. Legal basis: Art. 6 (1) (f) GDPR; our legitimate interest is keeping the
        service working and secure. You can object at any time (section 8).</p>

      <h2>6. Recipients and transfers</h2>
      <p>Vercel Inc. (hosting) and Supabase Inc. (database) process data on our behalf under data processing agreements. Both are US
        companies; transfers to the USA are based on the EU-US Data Privacy Framework and/or EU standard contractual clauses.</p>

      <h2>7. Retention</h2>
      <p>Statistics: 13 months, then deleted automatically. Error reports: 90 days. Server logs: as kept by Vercel, typically a few days. Data on your device: until
        you delete it.</p>

      <h2>8. Your rights</h2>
      <p>You have the right to access (Art. 15), rectification (Art. 16), erasure (Art. 17), restriction (Art. 18), data portability
        (Art. 20) and to withdraw consent (Art. 7 (3)). <b>You have the right to object at any time to processing based on Art. 6 (1) (f)
        GDPR (Art. 21)</b>, by e-mail to the address above. Because Minimum-level records carry no identifier, we usually cannot find
        or single out your records (Art. 11 GDPR). You can also complain to a data protection supervisory authority, for example the
        one in your federal state.</p>
      <p>There is no automated decision-making or profiling. You are not legally or contractually obliged to provide data.</p>

      <p className="muted small">Last updated {LEGAL_UPDATED}. <a href="/about">About</a> · <a href="/impressum">Impressum</a></p>
    </div></main>
  );
}
