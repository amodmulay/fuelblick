// The one global Tankerkönig budget (migration 0008): every upstream call in the app must first get a token here.
// Strict: at most one call per UPSTREAM_GAP_S (default and minimum 60 s) across api/fuel.ts and api/push-check.ts.
// Fails closed: if Supabase can't be asked, no token is granted.
import { sb, sbConf } from './sb.js';

export const API = 'https://creativecommons.tankerkoenig.de/json';
const GAP_S = Math.max(60, Number(process.env.UPSTREAM_GAP_S) || 60);

/** 0 = token granted (call upstream now); otherwise seconds until the next token. */
export async function takeToken(): Promise<number> {
  if (!sbConf()) return GAP_S;
  try {
    const n = Number(await sb('rpc/take_upstream', { method: 'POST', body: JSON.stringify({ p_gap_s: GAP_S }) }));
    return Number.isFinite(n) && n >= 0 ? n : GAP_S;
  } catch { return GAP_S; }
}

/** Counts each real upstream call (for /admin). Best effort. */
export const logCall = (kind: 'list' | 'detail' | 'prices', ok: boolean) =>
  sb('upstream_calls', { method: 'POST', prefer: 'return=minimal', body: JSON.stringify({ kind, ok }) }).catch(() => {});
