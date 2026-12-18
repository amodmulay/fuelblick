// Minimal Supabase REST helper for server functions (service role, never sent to clients).
export const sbConf = () => {
  const url = process.env.SUPABASE_URL, sk = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && sk ? { url, sk } : null;
};
export async function sb(path: string, init: RequestInit & { prefer?: string } = {}) {
  const c = sbConf();
  if (!c) throw new Error('supabase not configured');
  const headers: Record<string, string> = { apikey: c.sk, Authorization: `Bearer ${c.sk}`, 'Content-Type': 'application/json' };
  if (init.prefer) headers.Prefer = init.prefer;
  const r = await fetch(`${c.url}/rest/v1/${path}`, { ...init, headers, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`supabase ${r.status}`);
  return r.status === 204 || init.prefer?.includes('return=minimal') ? null : r.json();
}
