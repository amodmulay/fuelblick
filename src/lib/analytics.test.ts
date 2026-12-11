import { describe, expect, it, vi } from 'vitest';
import { BATCH, createTracker, K, QUEUE_CAP, type Batch, type KV } from './analytics';

function mem(): KV & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}
function setup(opts: { enabled?: boolean; ok?: boolean } = {}) {
  const storage = mem();
  let t = Date.parse('2026-01-01T10:00:00Z'), n = 0;
  const sent: { b: Batch; beacon: boolean }[] = [];
  const send = vi.fn(async (b: Batch, beacon: boolean) => { sent.push({ b, beacon }); return opts.ok ?? true; });
  const tr = createTracker({ enabled: opts.enabled ?? true, storage, now: () => t, uuid: () => `id-0000-${++n}`, send });
  return { tr, storage, sent, send, advance: (ms: number) => { t += ms; } };
}

describe('consent', () => {
  it('tracks nothing and stores no id without consent', async () => {
    const { tr, storage, send } = setup();
    tr.track('app_open');
    await tr.flush();
    expect(tr.pending()).toBe(0);
    expect(storage.m.has(K.anon)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  it('does nothing when disabled even with consent', () => {
    const { tr, storage } = setup({ enabled: false });
    tr.setConsent('full');
    tr.track('app_open');
    expect(tr.pending()).toBe(0);
    expect(storage.m.has(K.anon)).toBe(false);
  });
  it('creates ids after consent and wipes them on revoke', () => {
    const { tr, storage } = setup();
    tr.setConsent('full');
    tr.track('app_open');
    expect(storage.m.get(K.anon)).toBeTruthy();
    expect(tr.pending()).toBe(1);
    tr.setConsent('min');
    expect(tr.pending()).toBe(0);
    for (const k of [K.anon, K.session, K.queue]) expect(storage.m.has(k)).toBe(false);
  });
});

describe('sessions', () => {
  it('keeps the session within 30 min idle and renews after', () => {
    const { tr, storage, advance } = setup();
    tr.setConsent('full');
    tr.track('a'); const s1 = JSON.parse(storage.m.get(K.session)!).id;
    advance(29 * 60_000); tr.track('b'); expect(JSON.parse(storage.m.get(K.session)!).id).toBe(s1);
    advance(31 * 60_000); tr.track('c'); expect(JSON.parse(storage.m.get(K.session)!).id).not.toBe(s1);
  });
});

describe('batching', () => {
  it('sends at most 50 per batch and removes only sent events', async () => {
    const { tr, sent } = setup();
    tr.setConsent('full');
    for (let i = 0; i < 120; i++) tr.track('click', { i });
    await tr.flush();
    expect(sent[0].b.events).toHaveLength(BATCH);
    expect(tr.pending()).toBe(70);
    await tr.flush(true);
    expect(sent[1].beacon).toBe(true);
    expect(sent[1].b.events[0].props.i).toBe(50);
  });
  it('caps the queue at 500, dropping oldest', () => {
    const { tr, storage } = setup();
    tr.setConsent('full');
    for (let i = 0; i < 600; i++) tr.track('click', { i });
    expect(tr.pending()).toBe(QUEUE_CAP);
    expect(JSON.parse(storage.m.get(K.queue)!)[0].props.i).toBe(100);
  });
  it('keeps events when the send fails (offline) and retries', async () => {
    const { tr } = setup({ ok: false });
    tr.setConsent('full');
    tr.track('app_open');
    await tr.flush();
    expect(tr.pending()).toBe(1);
  });
  it('restores the queue from storage', () => {
    const a = setup();
    a.tr.setConsent('full'); a.tr.track('app_open');
    const tr2 = createTracker({ enabled: true, storage: a.storage, now: Date.now, uuid: () => 'x-0000-1', send: async () => true });
    expect(tr2.pending()).toBe(1);
  });
});

describe('minimum level', () => {
  it('sends only allowed events, without any id, and stores nothing but the choice', async () => {
    const { tr, storage, sent } = setup();
    tr.setConsent('min');
    tr.track('app_open'); tr.track('price_view', { fuel: 'e10' }, 'st-1'); tr.track('fuel_change'); tr.track('click');
    expect(tr.pending()).toBe(2);
    await tr.flush();
    expect(sent[0].b.anon_id).toBeUndefined();
    expect(sent[0].b.events.map((e) => e.name)).toEqual(['app_open', 'price_view']);
    expect(sent[0].b.events.every((e) => e.session_id === undefined)).toBe(true);
    expect([...storage.m.keys()]).toEqual([K.consent]);
  });
  it('maps the earlier yes/no banner answers to full/min', () => {
    const { tr, storage } = setup();
    storage.m.set(K.consent, 'yes'); expect(tr.consent()).toBe('full');
    storage.m.set(K.consent, 'no'); expect(tr.consent()).toBe('min');
  });
});
