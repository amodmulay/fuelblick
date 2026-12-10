// Fuel price proxy + shared cache. The Tankerkönig key lives only here (secret TANKERKOENIG_API_KEY).
// Upstream is called at most once per ~5 km cell per 5 minutes (and once per preferred station per 5 min),
// with a global cap of 20 calls/minute, no matter how many clients ask.
import { createClient } from "jsr:@supabase/supabase-js@2";

const API = "https://creativecommons.tankerkoenig.de/json";
const KEY = Deno.env.get("TANKERKOENIG_API_KEY") ?? "";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const TTL = 300, CELL = 0.05, RAD = 7;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Content-Type": "application/json",
};
const num = (v: unknown) => (typeof v === "number" ? v : null);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: cors });

type Row = {
  id: string; name?: string; brand?: string; street?: string; house_number?: string; post_code?: string;
  place?: string; lat?: number; lng?: number; e5: number | null; e10: number | null; diesel: number | null;
  is_open: boolean | null; price_at: string;
};

async function claim(key: string) {
  const { data } = await sb.rpc("fuel_claim", { p_key: key, p_ttl_seconds: TTL });
  return data === true;
}

// Upsert rows; append history only for stations whose price changed.
async function ingest(rows: Row[]) {
  if (!rows.length) return;
  const { data: old } = await sb.from("fuel_stations").select("id,e5,e10,diesel").in("id", rows.map((r) => r.id));
  const prev = new Map((old ?? []).map((o) => [o.id, o]));
  const changed = rows.filter((r) => {
    const o = prev.get(r.id);
    return !o || Number(o.e5) !== (r.e5 ?? 0) || Number(o.e10) !== (r.e10 ?? 0) || Number(o.diesel) !== (r.diesel ?? 0);
  });
  await sb.from("fuel_stations").upsert(rows);
  if (changed.length) {
    await sb.from("fuel_history").insert(changed.map((r) => ({ station_id: r.id, e5: r.e5, e10: r.e10, diesel: r.diesel })));
  }
}

async function refreshArea(lat: number, lng: number) {
  const key = `c:${Math.round(lat / CELL)}:${Math.round(lng / CELL)}`;
  if (!(await claim(key))) return;
  const cLat = Math.round(lat / CELL) * CELL, cLng = Math.round(lng / CELL) * CELL;
  const r = await fetch(`${API}/list.php?lat=${cLat}&lng=${cLng}&rad=${RAD}&sort=dist&type=all&apikey=${KEY}`);
  const j = await r.json().catch(() => null);
  if (!j?.ok) return;
  const now = new Date().toISOString();
  await ingest(j.stations.map((s: any) => ({
    id: s.id, name: s.name, brand: s.brand, street: s.street, house_number: s.houseNumber, post_code: String(s.postCode ?? ""),
    place: s.place, lat: s.lat, lng: s.lng, e5: num(s.e5), e10: num(s.e10), diesel: num(s.diesel), is_open: s.isOpen, price_at: now,
  })));
}

async function refreshStation(id: string) {
  const { data } = await sb.from("fuel_stations").select("price_at").eq("id", id).maybeSingle();
  if (!data || Date.now() - Date.parse(data.price_at) < TTL * 1000) return;
  if (!(await claim(`s:${id}`))) return;
  const r = await fetch(`${API}/prices.php?ids=${encodeURIComponent(id)}&apikey=${KEY}`);
  const j = await r.json().catch(() => null);
  const p = j?.ok && j.prices?.[id];
  if (!p) return;
  const { data: full } = await sb.from("fuel_stations").select("*").eq("id", id).single();
  await ingest([{ ...full, e5: num(p.e5), e10: num(p.e10), diesel: num(p.diesel), is_open: p.status === "open", price_at: new Date().toISOString() }]);
}

function km(aLat: number, aLng: number, bLat: number, bLng: number) {
  const r = Math.PI / 180, x = (bLng - aLng) * r * Math.cos(((aLat + bLat) / 2) * r), y = (bLat - aLat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const u = new URL(req.url);

  const hist = u.searchParams.get("history");
  if (hist) {
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    const { data } = await sb.from("fuel_history").select("ts,e5,e10,diesel").eq("station_id", hist).gte("ts", since).order("ts");
    return json({ history: data ?? [] });
  }

  const lat = Number(u.searchParams.get("lat")), lng = Number(u.searchParams.get("lng"));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return json({ error: "lat/lng required" }, 400);
  const pref = u.searchParams.get("pref");

  try {
    await refreshArea(lat, lng);
    if (pref) await refreshStation(pref);
  } catch (_) { /* serve cached data if upstream fails */ }

  const dLat = RAD / 111, dLng = RAD / (111 * Math.cos((lat * Math.PI) / 180));
  const { data } = await sb.from("fuel_stations").select("*")
    .gte("lat", lat - dLat).lte("lat", lat + dLat).gte("lng", lng - dLng).lte("lng", lng + dLng);
  const stations = (data ?? []).map((s) => ({ ...s, dist: +km(lat, lng, s.lat, s.lng).toFixed(1) }))
    .filter((s) => s.dist <= RAD).sort((a, b) => a.dist - b.dist).slice(0, 30);
  let preferred = pref ? stations.find((s) => s.id === pref) ?? null : null;
  if (pref && !preferred) {
    const { data: p } = await sb.from("fuel_stations").select("*").eq("id", pref).maybeSingle();
    preferred = p ? { ...p, dist: +km(lat, lng, p.lat, p.lng).toFixed(1) } : null;
  }
  return json({ preferred, stations, servedAt: new Date().toISOString() });
});
