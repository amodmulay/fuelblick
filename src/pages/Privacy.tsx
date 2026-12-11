// Must match what src/lib/analytics.ts, api/track.ts and api/_lib/ingest.ts actually collect.
export default function Privacy() {
  return (
    <main className="screen"><div className="measure prose">
      <h1 className="brand">Privacy</h1>
      <p><a href="/">← Back to Tanken</a></p>

      <h2>What stays on your device</h2>
      <p>Tanken stores your settings (location, fuel type, preferred station, theme, stats level), the last prices and your price history only on your device. Prices are fetched through our server from Tankerkönig. Your location is rounded to a grid of about 5 km before it leaves your device. If you search for a place, the search text goes to OpenStreetMap Nominatim.</p>

      <h2>Usage statistics</h2>
      <p>Tanken is free. It relies on anonymous usage statistics to improve the app, build new features and fund itself through advertising (we show advertisers only aggregated numbers). Before first use you choose one of two levels. You can change it any time in settings.</p>

      <h3>Minimum</h3>
      <p>Nothing is stored on your device for statistics and no identifier is created. We only count: the app was opened, the stats level was chosen, a station price was shown (public station ID, brand and town, fuel type) and a list of nearby stations was shown (fuel type and number of stations). Each with the time and page path. These events cannot be linked to each other or to you.</p>

      <h3>Maximum</h3>
      <p>In addition, Tanken creates a random ID on your device and a session ID that changes after 30 minutes of inactivity, so we can count returning users. With each event it sends:</p>
      <ul>
        <li>the event name (opened the app, setup steps, a station price was shown, a list was shown, changed fuel, theme or stats level, went offline, installed, tapped a marked button) and the time,</li>
        <li>for station events, the public station ID and its brand and town,</li>
        <li>small details like fuel type, number of stations in a list, whether you used GPS or search, and for a search only the length of the text and whether something was found,</li>
        <li>the page path (/ or /privacy).</li>
      </ul>
      <p>Switching to Minimum deletes the random ID and any unsent events from your device.</p>

      <h3>Both levels</h3>
      <p>Our server adds your country, region and city as estimated by our host (Vercel) from the connection, plus device type (phone, tablet, desktop), operating system and browser family. We never read or store your IP address, your coordinates, or anything you type.</p>
      <p>Data is stored in a database in the EU (Supabase) and raw events are deleted after 13 months. Only the app owner can see the reports. Raw data is not shared with or sold to anyone, and no third-party analytics or ad trackers are used.</p>

      <h2>Price data</h2>
      <p>Preise: Tankerkönig (MTS-K), CC BY 4.0.</p>
    </div></main>
  );
}
