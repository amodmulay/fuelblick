// Error log writer (migration 0009). Best effort: never throws and never waits long, so logging can't make a failure worse.
// Used by api/log-error.ts (errors reported by the app) and by the API functions for their own failures.
// Privacy: no IP, no user ID, no typed text. Text is cleaned first: URLs lose their query string/fragment (that is where
// coordinates or search text could be), e-mail addresses are replaced, everything is truncated.
import { createHash } from 'node:crypto';
import { sbConf } from './sb.js';

export type ErrorReport = {
  source: 'client' | 'server'; area: string; message: string; stack?: string | null;
  path?: string | null; build?: string | null; device?: string | null; os?: string | null; browser?: string | null;
};

const URL_RE = /https?:\/\/[^\s)'"<>]+/gi;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
// eslint-disable-next-line no-control-regex
const CTRL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Strips what could identify someone (URL query strings and fragments, e-mail addresses, control characters), then truncates. */
export function clean(s: unknown, max: number): string {
  const t = typeof s === 'string' ? s : s == null ? '' : String(s);
  return t.replace(URL_RE, (u) => u.split(/[?#]/)[0]).replace(EMAIL_RE, '[email]').replace(CTRL_RE, '').slice(0, max);
}

/** Makes messages that differ only in IDs or long numbers group together. Short numbers (HTTP 401 vs 503) stay distinct. */
export const normalize = (m: string) => m.toLowerCase()
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
  .replace(/[0-9a-f]{16,}/g, '<hex>')
  .replace(/\d{5,}/g, '<n>');

export const fingerprint = (r: Pick<ErrorReport, 'source' | 'area' | 'message'>) =>
  createHash('sha1').update(`${r.source}|${r.area}|${normalize(r.message)}`).digest('hex').slice(0, 24);

// The same error is written at most once per 30 s per function instance, so a failing cron or a crash loop can't flood the
// database. Counts in /admin are therefore approximate (a lower bound).
const recent = new Map<string, number>();
const SKIP_MS = 30_000;

export async function recordError(r: ErrorReport): Promise<void> {
  try {
    const c = sbConf();
    if (!c) return;
    const rep = {
      source: r.source, area: clean(r.area, 60) || 'unknown', message: clean(r.message, 300) || '(empty)',
      stack: r.stack ? clean(r.stack, 2000) : null, path: r.path ? clean(r.path, 100) : null, build: r.build ? clean(r.build, 16) : null,
      device: r.device ? clean(r.device, 20) : null, os: r.os ? clean(r.os, 20) : null, browser: r.browser ? clean(r.browser, 20) : null,
    };
    const fp = fingerprint(rep);
    const now = Date.now(), last = recent.get(fp);
    if (last !== undefined && now - last < SKIP_MS) return;
    if (recent.size > 500) recent.clear();
    recent.set(fp, now);
    await fetch(`${c.url}/rest/v1/rpc/log_app_error`, {
      method: 'POST',
      headers: { apikey: c.sk, Authorization: `Bearer ${c.sk}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_fp: fp, p_source: rep.source, p_area: rep.area, p_message: rep.message, p_stack: rep.stack,
        p_path: rep.path, p_build: rep.build, p_device: rep.device, p_os: rep.os, p_browser: rep.browser,
      }),
      signal: AbortSignal.timeout(1500),
    }).catch(() => {});
  } catch { /* logging must never fail the request */ }
}

/** For the API functions' own failures: writes to the Vercel runtime log and to the error table. Await it before responding. */
export async function logServerError(area: string, e: unknown): Promise<void> {
  const message = e instanceof Error ? e.message : String(e);
  console.error(`[${area}]`, message);
  await recordError({ source: 'server', area, message, stack: e instanceof Error ? e.stack : null });
}
