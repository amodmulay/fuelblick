// Price-drop checker, called every minute (testing; see migration 0007 to slow it down) by Supabase pg_cron (migration 0007) with `Authorization: Bearer $CRON_SECRET`.
//
// Tankerkönig rules: ONE upstream call per run, to prices.php (the endpoint meant for repeated price checks; max 10 ids).
// It takes the 10 subscribed stations checked longest ago, so with many stations each is checked less often instead of
// calling upstream more. At one run per minute this uses Tankerkönig's whole 1 req/min budget, shared with /api/fuel:
// fine for testing, slow the cron down before real users rely on it.
//
// Per subscription: a push is sent when the price falls below its baseline, the last push was ≥ MIN_GAP ago and the
// user's daily limit (per_day, chosen in Settings; days in Europe/Berlin) is not used up.
// The baseline follows the price up (so "drop" means below the recent level) and resets to the price after each push.
// Test subscriptions (see api/push.ts) get a push on every run, even without a change, ignoring gap and daily limit.
import webpush from 'web-push';
import { sb, sbConf } from './_lib/sb.js';

const API = 'https://creativecommons.tankerkoenig.de/json';
// TIMING: minimum minutes between two pushes to one user. 1 for testing; set env PUSH_MIN_GAP_MIN (e.g. 150) to change.
const MIN_GAP_MS = (Number(process.env.PUSH_MIN_GAP_MIN) || 1) * 60_000;
const LABEL: Record<string, string> = { e5: 'Super E5', e10: 'Super E10', diesel: 'Diesel' };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const eur = (v: number) => v.toFixed(3).replace('.', ',') + ' €';

type Sub = { endpoint: string; p256dh: string; auth: string; station_id: string; station_name: string; fuel: string;
  test: boolean; baseline: number | null; notified_at: string | null; per_day: number; day: string | null; day_count: number };

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET, key = process.env.TANKERKOENIG_API_KEY;
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'forbidden' }, 403);
  if (!key || !pub || !priv || !sbConf()) return json({ error: 'not configured' }, 503);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://tanken-plum.vercel.app/impressum', pub, priv);

  // The 10 stations due first (oldest checked_at, never-checked first).
  const order: { station_id: string }[] = await sb('push_subs?select=station_id&order=checked_at.asc.nullsfirst&limit=500');
  const ids = [...new Set(order.map((r) => r.station_id))].slice(0, 10);
  if (!ids.length) return json({ ok: true, stations: 0 });

  const j: any = await fetch(`${API}/prices.php?ids=${ids.join(',')}&apikey=${key}`).then((r) => r.json()).catch(() => null);
  await sb('upstream_calls', { method: 'POST', prefer: 'return=minimal', body: JSON.stringify({ kind: 'prices', ok: !!j?.ok }) }).catch(() => {});
  if (!j?.ok) return json({ error: 'upstream' }, 502);

  const subs: Sub[] = await sb(`push_subs?station_id=in.(${ids.join(',')})&select=*`);
  const now = Date.now(), nowIso = new Date(now).toISOString();
  const today = new Date(now).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    const p = j.prices?.[s.station_id];
    const price = p?.status === 'open' && typeof p[s.fuel] === 'number' ? (p[s.fuel] as number) : null;
    const patch: Record<string, unknown> = { checked_at: nowIso };
    if (price !== null) {
      const base = s.baseline === null ? null : Number(s.baseline);
      const used = s.day === today ? s.day_count : 0;
      const allowed = used < s.per_day && (!s.notified_at || now - Date.parse(s.notified_at) >= MIN_GAP_MS);
      const notify = s.test || (base !== null && price < base && allowed);
      if (notify) {
        const diff = base === null ? 0 : Math.round((price - base) * 100);
        const body = `${LABEL[s.fuel]}: ${eur(price)}${diff ? ` (${diff < 0 ? '−' : '+'}${Math.abs(diff)} ct)` : ''}${s.test ? ' · test' : ''}`;
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ title: s.station_name || 'Tanken', body }), { TTL: 3600, urgency: 'normal' });
          sent++;
          patch.notified_at = nowIso;
          patch.baseline = price;
          patch.day = today;
          patch.day_count = used + 1;
        } catch (e: any) {
          // Subscription gone (user revoked permission / uninstalled): drop it.
          if (e?.statusCode === 404 || e?.statusCode === 410) {
            await sb(`push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
            return;
          }
        }
      } else if (base === null || price > base) patch.baseline = price;
    }
    await sb(`push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify(patch) }).catch(() => {});
  }));
  return json({ ok: true, stations: ids.length, subs: subs.length, sent });
}
