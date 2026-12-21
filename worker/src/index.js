// LastCall Worker (Cloudflare) — v1.1
//  1. TfL proxy: keeps the TfL app_key server-side (secret TFL_APP_KEY), allows only the read-only
//     endpoints LastCall uses, and edge-caches responses briefly.
//  2. Background reminders: stores each device's leave time and sends Web Push notifications from a
//     cron trigger (every minute), plus a disruption alert if a line on the journey is suspended.
//
// Bindings (set in the Cloudflare dashboard):
//   TFL_APP_KEY      secret   — TfL API key (optional but recommended)
//   ALLOWED_ORIGINS  text     — e.g. https://brijeshgor-cpu.github.io (empty = any origin)
//   LASTCALL_KV      KV       — stores the push signing keys and reminder schedules
//   Cron trigger     "* * * * *"
// No other setup: the Worker creates its own VAPID push keys on first use and keeps them in KV.

const ALLOWED = [/^\/StopPoint\/Search\//, /^\/StopPoint$/, /^\/StopPoint\/[^/]+\/Arrivals$/, /^\/Journey\/JourneyResults\//, /^\/Line\/[^/]+\/Status$/];
const TTL = (path) => (path.startsWith('/StopPoint/Search') ? 3600 : path === '/StopPoint' ? 600 : path.includes('/Arrivals') ? 20 : path.startsWith('/Line') ? 45 : 30);
const MIN = 60_000;
const BLOCKING = new Set([1, 2, 3, 4, 5, 6, 11, 16]); // closed, suspended, part suspended/closure, severe delays, not running

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    try {
      if (url.pathname.startsWith('/push/')) return withCors(await handlePush(req, url, env), cors);
      if (req.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
      if (!ALLOWED.some((r) => r.test(url.pathname))) return new Response('Not found', { status: 404, headers: cors });
      return withCors(await proxyTfl(url, env, ctx), cors);
    } catch (e) {
      return withCors(json({ error: e.message || 'error' }, 500), cors);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runSchedules(env, Date.now()));
  },
};

// ---------------- TfL proxy ----------------
async function proxyTfl(url, env, ctx) {
  const upstream = new URL(`https://api.tfl.gov.uk${url.pathname}`);
  url.searchParams.forEach((v, k) => { if (k !== 'app_key') upstream.searchParams.set(k, v); });
  const cacheKey = new Request(upstream.toString());
  const cache = caches.default;
  let res = await cache.match(cacheKey);
  if (!res) {
    if (env.TFL_APP_KEY) upstream.searchParams.set('app_key', env.TFL_APP_KEY);
    const up = await fetch(upstream.toString(), { headers: { Accept: 'application/json' }, cf: { cacheTtl: 0 } });
    res = new Response(up.body, { status: up.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${TTL(url.pathname)}` } });
    if (up.status === 200 || up.status === 300) ctx.waitUntil(cache.put(cacheKey, res.clone()));
  }
  return new Response(res.body, res);
}

function corsHeaders(req, env) {
  const origin = req.headers.get('Origin') || '';
  const allow = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
  return {
    'Access-Control-Allow-Origin': allow.length === 0 ? '*' : allow.includes(origin) ? origin : allow[0],
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Accept, Content-Type',
    Vary: 'Origin',
  };
}
function withCors(res, cors) { const out = new Response(res.body, res); for (const [k, v] of Object.entries(cors)) out.headers.set(k, v); return out; }
function json(o, status = 200) { return new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }); }

// ---------------- Push API ----------------
async function handlePush(req, url, env) {
  if (!env.LASTCALL_KV) return json({ error: 'Background reminders are not set up on this Worker (no LASTCALL_KV binding).' }, 501);
  const route = url.pathname;
  if (route === '/push/key' && req.method === 'GET') return json({ publicKey: (await vapidKeys(env)).publicKey });

  if (route === '/push/schedule' && req.method === 'PUT') {
    const b = await req.json();
    const err = validate(b); if (err) return json({ error: err }, 400);
    const all = await loadSchedules(env);
    const prev = all[b.id];
    const now = Date.now();
    // Keep "already sent" marks only for reminders whose moment has passed at the new leave time.
    const sent = (prev?.sent || []).filter((m) => prev.leave === b.leave || now >= b.leave - m * MIN);
    all[b.id] = {
      sub: b.subscription, leave: b.leave, reminders: b.reminders.slice(0, 6), sent,
      station: String(b.station || '').slice(0, 80), destination: String(b.destination || '').slice(0, 80),
      lines: (b.lines || []).filter((l) => /^[a-z0-9-]{2,30}$/.test(l)).slice(0, 6),
      lineAlerts: prev?.lineAlerts || [], expires: b.leave + 3 * 60 * MIN,
    };
    await saveSchedules(env, all);
    return json({ ok: true });
  }
  if (route === '/push/schedule' && req.method === 'DELETE') {
    const id = url.searchParams.get('id');
    const all = await loadSchedules(env);
    if (id && all[id]) { delete all[id]; await saveSchedules(env, all); }
    return json({ ok: true });
  }
  if (route === '/push/test' && req.method === 'POST') {
    const b = await req.json();
    if (!b?.subscription?.endpoint) return json({ error: 'subscription required' }, 400);
    const r = await sendPush(env, b.subscription, { title: 'LastCall', body: 'Background alerts are working. You will be reminded before your leave time.', tag: 'lastcall-test' });
    return json({ ok: r.ok, status: r.status }, r.ok ? 200 : 502);
  }
  return json({ error: 'not found' }, 404);
}

function validate(b) {
  if (!b || typeof b.id !== 'string' || !/^[a-zA-Z0-9-]{8,64}$/.test(b.id)) return 'id required';
  const s = b.subscription;
  if (!s?.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) return 'valid push subscription required';
  if (!Number.isFinite(b.leave) || b.leave < Date.now() - 6 * 60 * MIN || b.leave > Date.now() + 24 * 60 * MIN) return 'leave time out of range';
  if (!Array.isArray(b.reminders) || b.reminders.some((m) => !Number.isInteger(m) || m < 0 || m > 120)) return 'reminders must be minutes 0–120';
  return null;
}

async function loadSchedules(env) { return (await env.LASTCALL_KV.get('schedules', 'json')) || {}; }
async function saveSchedules(env, all) { await env.LASTCALL_KV.put('schedules', JSON.stringify(all)); }

// ---------------- Cron ----------------
export async function runSchedules(env, now, fetchImpl = fetch) {
  if (!env.LASTCALL_KV) return { sent: 0 };
  const all = await loadSchedules(env);
  let changed = false; let sent = 0;
  const fmt = (t) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t));

  // Disruption check every 5 minutes for journeys leaving within the next 3 hours.
  let statusById = null;
  const minute = Math.floor(now / MIN);
  const watchLines = [...new Set(Object.values(all).filter((s) => s.leave > now - 30 * MIN && s.leave < now + 180 * MIN).flatMap((s) => s.lines))];
  if (minute % 5 === 0 && watchLines.length) {
    try {
      const u = new URL(`https://api.tfl.gov.uk/Line/${watchLines.join(',')}/Status`);
      if (env.TFL_APP_KEY) u.searchParams.set('app_key', env.TFL_APP_KEY);
      const r = await fetchImpl(u.toString(), { headers: { Accept: 'application/json' } });
      if (r.ok) statusById = new Map((await r.json()).map((l) => [l.id, l]));
    } catch { /* try again next run */ }
  }

  for (const [id, s] of Object.entries(all)) {
    if (now > s.expires) { delete all[id]; changed = true; continue; }
    const msgs = [];
    for (const m of [...s.reminders].sort((a, b) => b - a)) {
      const at = s.leave - m * MIN;
      if (now >= at && now < at + 10 * MIN && !s.sent.includes(m)) {
        s.sent.push(m); changed = true;
        msgs.push({ title: m === 0 ? 'Leave now' : `Leave in ${m} min`, body: m === 0
          ? `Leave now for your last train from ${s.station}.`
          : m >= 15 ? `Time to wrap up. Leave by ${fmt(s.leave)} to catch your last train home from ${s.station}.`
            : `Get ready. Leave by ${fmt(s.leave)} for your train from ${s.station}.`, tag: `lastcall-${id}` });
      }
    }
    if (statusById) {
      for (const lineId of s.lines) {
        const l = statusById.get(lineId); if (!l) continue;
        const bad = (l.lineStatuses || []).find((st) => BLOCKING.has(st.statusSeverity));
        const key = `${lineId}:${bad?.statusSeverity}`;
        if (bad && !s.lineAlerts.includes(key)) {
          s.lineAlerts.push(key); changed = true;
          msgs.push({ title: `${l.name}: ${bad.statusSeverityDescription}`, body: `This may affect your journey home. Open LastCall to recalculate your leave time.`, tag: `lastcall-line-${id}` });
        }
      }
    }
    for (const msg of msgs) { // reminders and line alerts use different tags, so neither replaces the other
      const r = await sendPush(env, s.sub, msg, fetchImpl);
      if (r.status === 404 || r.status === 410) { delete all[id]; changed = true; break; }
      if (r.ok) sent++;
    }
  }
  if (changed) await saveSchedules(env, all);
  return { sent };
}

// ---------------- Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID) ----------------
const enc = new TextEncoder();
export const b64u = {
  enc(buf) { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  dec(str) { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)); return Uint8Array.from(s, (c) => c.charCodeAt(0)); },
};
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

export async function vapidKeys(env) {
  let k = await env.LASTCALL_KV.get('vapid', 'json');
  if (k) return k;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  k = { publicKey: b64u.enc(await crypto.subtle.exportKey('raw', pair.publicKey)), privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey) };
  await env.LASTCALL_KV.put('vapid', JSON.stringify(k));
  return k;
}

export async function vapidAuth(env, endpoint, keys = null) {
  const k = keys || await vapidKeys(env);
  const aud = new URL(endpoint).origin;
  const header = b64u.enc(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u.enc(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'https://brijeshgor-cpu.github.io/lastcall/' })));
  const key = await crypto.subtle.importKey('jwk', k.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64u.enc(sig)}, k=${k.publicKey}`;
}

export async function encryptPayload(sub, plaintext) {
  const uaPublic = b64u.dec(sub.keys.p256dh);
  const authSecret = b64u.dec(sub.keys.auth);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  const prkKey = await hmac(authSecret, shared);
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(enc.encode(plaintext), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // record size 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

export async function sendPush(env, sub, payload, fetchImpl = fetch) {
  const body = await encryptPayload(sub, JSON.stringify(payload));
  return fetchImpl(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidAuth(env, sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '1800', Urgency: 'high' },
    body,
  });
}
