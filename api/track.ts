// Analytics ingest. Only this function writes events, using the Supabase service role key (server-side env only).
// If SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set, it accepts and discards everything.
import { logServerError } from './_lib/errlog.js';
import { handleTrack, MIN_KEY, rateLimiter, type Row } from './_lib/ingest.js';

// 30 batches/min per device id; minimum-level batches have no id, so they share one bigger bucket per instance.
const perId = rateLimiter(30, 60_000), minimum = rateLimiter(2000, 60_000);
const allow = (key: string) => (key === MIN_KEY ? minimum(key) : perId(key));

export async function POST(req: Request) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return new Response(null, { status: 204 });
  return handleTrack(req, {
    now: Date.now,
    allow,
    insert: async (rows: Row[]) => {
      const r = await fetch(`${url}/rest/v1/tanken_events`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(rows),
      });
      if (!r.ok) {
        const e = new Error(`insert ${r.status}`);
        await logServerError('api/track', e); // the client keeps the batch and retries; this makes the failure visible in /admin
        throw e;
      }
    },
    // Keep a user_id only if Supabase confirms the token belongs to a signed-in user.
    verifyUser: async (token: string) => {
      const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
      if (!r.ok) return null;
      const u = (await r.json()) as { id?: string };
      return typeof u.id === 'string' ? u.id : null;
    },
  });
}
