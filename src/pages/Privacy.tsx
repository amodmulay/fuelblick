// Must match what src/lib/analytics.ts, api/track.ts and api/_lib/ingest.ts actually collect.
export default function Privacy() {
  return (
    <main className="screen"><div className="measure prose">
      <h1 className="brand">Privacy</h1>
      <p><a href="/">← Back to Tanken</a></p>

      <h2>Without your consent</h2>
      <p>Tanken stores your settings (location, fuel type, preferred station), the last prices and your price history only on your device. Prices are fetched through our server from Tankerkönig. Your location is rounded to a grid of about 5 km before it leaves your device. If you search for a place, the search text goes to OpenStreetMap Nominatim. No usage statistics are collected and no identifier is created.</p>

      <h2>If you tap “Allow”</h2>
      <p>Tanken then counts anonymous usage so we can improve the app. It creates a random ID on your device and a session ID that changes after 30 minutes of inactivity. With each event it sends:</p>
      <ul>
        <li>the event name (opened the app, setup steps, a station price was shown, a list was shown, changed fuel or theme, went offline, installed, consent given, tapped a marked button) and the time,</li>
        <li>for station events, the public station ID and its brand and town,</li>
        <li>small details like fuel type, number of stations in a list, whether you used GPS or search, and for a search only the length of the text and whether something was found,</li>
        <li>the page path (/ or /privacy).</li>
      </ul>
      <p>Our server adds your country, region and city as estimated by our host (Vercel) from the connection, plus device type (phone, tablet, desktop), operating system and browser family. We never read or store your IP address, your coordinates, or anything you type.</p>
      <p>Data is stored in a database in the EU (Supabase) and raw events are deleted after 13 months. Only the app owner can see aggregated reports. Nothing is shared with or sold to anyone, and no third-party analytics are used.</p>

      <h2>Changing your mind</h2>
      <p>Open settings (gear icon) and turn usage statistics off. That deletes the random ID and any unsent events from your device.</p>

      <h2>Price data</h2>
      <p>Preise: Tankerkönig (MTS-K), CC BY 4.0.</p>
    </div></main>
  );
}
