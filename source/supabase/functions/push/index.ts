// Insel-Quest: Mitteilungen
//  * action 'cron'  – vom Zeitplan alle 5 Minuten: fällige Erinnerungen an die Kinder-Geräte
//  * action 'send'  – ein Elternteil schickt eine Erinnerung (fertiger Text oder eigener)
//  * action 'test'  – Probe-Mitteilung an das eigene Gerät
import { sendPush, generateVapidKeys } from './webpush.ts';
import { MESSAGES, zurichNow, dueReminders } from './logic.ts';

const BASE = Deno.env.get('SUPABASE_URL')!;
const parse = (s: string | undefined) => { try { return s ? JSON.parse(s) : null; } catch (_e) { return null; } };
const SECRET: string = (parse(Deno.env.get('SUPABASE_SECRET_KEYS')) || {}).default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PUBLIC: string = (parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')) || {}).default || Deno.env.get('SUPABASE_ANON_KEY')!;
const SUBJECT = 'https://sashimi82.github.io/trocken-quest/';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

function adminHeaders(): Record<string, string> {
  return SECRET.startsWith('sb_') ? { apikey: SECRET } : { apikey: SECRET, Authorization: 'Bearer ' + SECRET };
}
async function db(method: string, path: string, body?: unknown, prefer?: string): Promise<any> {
  const res = await fetch(BASE + '/rest/v1/' + path, { method, headers: { ...adminHeaders(), 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) }, body: body == null ? undefined : JSON.stringify(body) });
  const t = await res.text();
  if (!res.ok) throw new Error('db ' + res.status + ' ' + t);
  return t ? JSON.parse(t) : null;
}
async function config(): Promise<any> {
  let [c] = await db('GET', 'push_config?id=eq.1&select=*');
  if (c && !c.vapid_public) {
    const k = await generateVapidKeys();
    [c] = await db('PATCH', 'push_config?id=eq.1&vapid_public=is.null', { vapid_public: k.publicKey, vapid_private: k.privateJwk }, 'return=representation');
    if (!c) [c] = await db('GET', 'push_config?id=eq.1&select=*');
  }
  return c;
}
async function userOf(req: Request): Promise<string | null> {
  const tok = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!tok || tok.startsWith('sb_')) return null;
  const res = await fetch(BASE + '/auth/v1/user', { headers: { apikey: PUBLIC, Authorization: 'Bearer ' + tok } });
  if (!res.ok) return null;
  const u = await res.json();
  return u && u.id ? u.id : null;
}
// An Geräte senden; ungültige Abos löschen. Ergebnis: Anzahl angenommener Mitteilungen
async function deliver(cfg: any, subs: any[], kind: string, text: string, view: string, opts?: any, diag?: any[]): Promise<number> {
  const vapid = { publicKey: cfg.vapid_public, privateJwk: cfg.vapid_private, subject: SUBJECT };
  let ok = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      const r = await sendPush(s, { title: text, view, tag: kind }, vapid, opts || {});
      const st = r.status;
      if (diag) diag.push({ host: new URL(s.endpoint).host, status: st, reason: r.reason });
      if (st >= 200 && st < 300) ok++;
      else if (st === 404 || st === 410) await db('DELETE', 'push_subs?endpoint=eq.' + encodeURIComponent(s.endpoint));
      else console.log('push status', st, r.reason);
    } catch (e) { console.log('push error', String(e)); }
  }));
  return ok;
}
async function kidSubs(familyId: string): Promise<any[]> {
  const kids = await db('GET', 'members?family_id=eq.' + familyId + '&role=eq.kind&select=user_id');
  if (!kids.length) return [];
  return db('GET', 'push_subs?user_id=in.(' + kids.map((k: any) => k.user_id).join(',') + ')&select=endpoint,p256dh,auth');
}

async function cron(cfg: any): Promise<unknown> {
  const now = zurichNow();
  const families = await db('GET', 'settings?select=family_id,data');
  const report: any[] = [];
  for (const f of families) {
    const sentRows = await db('GET', 'push_log?family_id=eq.' + f.family_id + '&day=eq.' + now.day + '&auto=eq.true&select=kind');
    const sent = new Set<string>(sentRows.map((r: any) => r.kind));
    const ev = await db('GET', 'events?family_id=eq.' + f.family_id + '&day=eq.' + now.day + '&type=eq.quest&select=body');
    const quests: Record<string, number> = {};
    ev.forEach((e: any) => { const q = e.body && e.body.questId; if (q) quests[q] = (quests[q] || 0) + 1; });
    const due = dueReminders(f.data || {}, now, sent, quests);
    if (!due.length) continue;
    const subs = await kidSubs(f.family_id);
    for (const kind of due) {
      const m = MESSAGES[kind];
      const n = subs.length ? await deliver(cfg, subs, kind, m.text, m.view) : 0;
      await db('POST', 'push_log', { family_id: f.family_id, day: now.day, kind, text: m.text, by: 'auto', auto: true, sent: n }, 'return=minimal');
      report.push({ kind, sent: n });
    }
  }
  return { ok: true, day: now.day, report };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));
    const cfg = await config();
    if (body.action === 'diag') {
      if (!cfg || req.headers.get('x-cron') !== cfg.cron_secret) return json({ error: 'nicht erlaubt' }, 401);
      const subs = await db('GET', 'push_subs?select=endpoint,p256dh,auth');
      const out: any[] = [];
      await deliver(cfg, subs, 'test', String(body.text || 'Test ✓'), 'heute', body.opts || {}, out);
      return json({ out });
    }
    if (body.action === 'cron') {
      if (!cfg || req.headers.get('x-cron') !== cfg.cron_secret) return json({ error: 'nicht erlaubt' }, 401);
      return json(await cron(cfg));
    }
    const uid = await userOf(req);
    if (!uid) return json({ error: 'nicht angemeldet' }, 401);
    const [me] = await db('GET', 'members?user_id=eq.' + uid + '&select=family_id,role,device');
    if (!me) return json({ error: 'kein Mitglied' }, 403);
    if (body.action === 'test') {
      const subs = await db('GET', 'push_subs?user_id=eq.' + uid + '&select=endpoint,p256dh,auth');
      const n = await deliver(cfg, subs, 'test', 'Mitteilungen sind eingeschaltet ✓', 'heute');
      return json({ ok: true, sent: n, devices: subs.length });
    }
    if (body.action === 'send') {
      if (me.role !== 'eltern') return json({ error: 'nur Eltern' }, 403);
      const kind = MESSAGES[body.kind] ? body.kind : 'eigene';
      const text = kind === 'eigene' ? String(body.text || '').trim().slice(0, 140) : MESSAGES[kind].text;
      if (!text) return json({ error: 'leer' }, 400);
      const subs = await kidSubs(me.family_id);
      const n = subs.length ? await deliver(cfg, subs, kind, text, kind === 'eigene' ? 'heute' : MESSAGES[kind].view) : 0;
      const now = zurichNow();
      await db('POST', 'push_log', { family_id: me.family_id, day: now.day, kind, text, by: me.device || 'eltern', auto: false, sent: n }, 'return=minimal');
      return json({ ok: true, sent: n, devices: subs.length });
    }
    return json({ error: 'unbekannt' }, 400);
  } catch (e) {
    console.log('error', String(e));
    return json({ error: 'Fehler' }, 500);
  }
});
