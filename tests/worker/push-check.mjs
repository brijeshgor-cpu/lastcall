// Worker push tests: encryption is checked against the independent http_ece library.
// Run: npm install && node tests/worker/push-check.mjs
import { createRequire } from 'module'; const require = createRequire(import.meta.url);
const ece = require('http_ece'); const nodeCrypto = require('crypto');
const W = await import('../../worker/src/index.js');
const assert = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };

// fake browser subscription
const ua = nodeCrypto.createECDH('prime256v1'); ua.generateKeys();
const auth = nodeCrypto.randomBytes(16);
const sub = { endpoint: 'https://web.push.apple.com/abc123', keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };

// 1. encryption round-trip with independent library
const body = await W.encryptPayload(sub, JSON.stringify({ title: 'Hi', body: 'Leave in 15 min' }));
const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ua, authSecret: auth });
assert(plain.toString() === '{"title":"Hi","body":"Leave in 15 min"}', 'aes128gcm payload decrypts with http_ece');

// 2. VAPID JWT verifies with node crypto
const kv = new Map(); const env = { LASTCALL_KV: { get: async (k, t) => (kv.has(k) ? (t === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null), put: async (k, v) => kv.set(k, v) } };
const authz = await W.vapidAuth(env, sub.endpoint);
const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(authz);
const [h, c, s] = jwt.split('.');
const pub = nodeCrypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: Buffer.from(W.b64u.dec(k)).subarray(1, 33).toString('base64url'), y: Buffer.from(W.b64u.dec(k)).subarray(33).toString('base64url') }, format: 'jwk' });
assert(nodeCrypto.verify('sha256', Buffer.from(`${h}.${c}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')), 'VAPID ES256 signature verifies');
const claims = JSON.parse(Buffer.from(c, 'base64url')); assert(claims.aud === 'https://web.push.apple.com' && claims.sub.startsWith('https://'), 'VAPID claims aud/sub');
assert((await W.vapidKeys(env)).publicKey === k, 'VAPID keys persisted in KV and reused');

// 3. schedule API + cron
const call = (method, path, b) => W.default.fetch(new Request('https://w.dev' + path, { method, body: b ? JSON.stringify(b) : undefined, headers: { Origin: 'https://brijeshgor-cpu.github.io', 'Content-Type': 'application/json' } }), { ...env, ALLOWED_ORIGINS: 'https://brijeshgor-cpu.github.io' }, { waitUntil() {} });
const leave = Math.ceil(Date.now() / 300000) * 300000 + 22 * 60_000; // 2 min past a 5-min boundary
let r = await call('PUT', '/push/schedule', { id: 'device-12345678', subscription: sub, leave, reminders: [30, 15, 5, 0], station: 'Charing Cross', lines: ['bakerloo', 'metropolitan'] });
assert(r.status === 200 && r.headers.get('access-control-allow-origin') === 'https://brijeshgor-cpu.github.io', 'PUT schedule + CORS');
r = await call('PUT', '/push/schedule', { id: 'x', subscription: sub, leave, reminders: [15] }); assert(r.status === 400, 'rejects bad id');
const posts = [];
const fakeFetch = async (u, o) => { if (String(u).includes('api.tfl.gov.uk')) return new Response(JSON.stringify([{ id: 'metropolitan', name: 'Metropolitan', lineStatuses: [{ statusSeverity: 2, statusSeverityDescription: 'Suspended' }] }])); posts.push({ u, o, plain: ece.decrypt(Buffer.from(o.body), { version: 'aes128gcm', privateKey: ua, authSecret: auth }).toString() }); return new Response('', { status: 201 }); };
const M = 60_000; const t15 = Math.floor((leave - 15 * M) / M) * M + M; // a non-multiple-of-5 minute is fine
let res = await W.runSchedules(env, leave - 25 * M + 1000, fakeFetch); // 30-min reminder overdue by 5 → within 10-min window
res = await W.runSchedules(env, leave - 24 * M, fakeFetch); // nothing new
res = await W.runSchedules(env, leave - 15 * M + 1000, fakeFetch); // 15-min
assert(posts.length === 2 && JSON.parse(posts[1].plain).title === 'Leave in 15 min', `reminders fire once each (${posts.map((p) => JSON.parse(p.plain).title).join(' | ')})`);
assert(posts[0].o.headers['Content-Encoding'] === 'aes128gcm' && posts[0].o.headers.Authorization.startsWith('vapid t='), 'push headers');
// disruption alert on a 5-minute boundary
const five = Math.ceil((leave - 12 * M) / (5 * M)) * 5 * M;
await W.runSchedules(env, five, fakeFetch);
assert(JSON.parse(posts.at(-1).plain).title === 'Metropolitan: Suspended', 'line suspension alert');
// leave time moves later → 15-min reminder re-arms
await call('PUT', '/push/schedule', { id: 'device-12345678', subscription: sub, leave: leave + 20 * M, reminders: [30, 15, 5, 0], station: 'Charing Cross', lines: ['bakerloo'] });
const n = posts.length; await W.runSchedules(env, leave + 5 * M + 1000, fakeFetch);
assert(posts.length === n + 1 && JSON.parse(posts.at(-1).plain).title === 'Leave in 15 min', 'deadline change re-arms reminders');
// expired subscription removed
const gone = async (u, o) => new Response('', { status: 410 });
await W.runSchedules(env, leave + 15 * M + 1000, gone);
assert(!JSON.parse(kv.get('schedules'))['device-12345678'], '410 Gone removes the device');
r = await call('GET', '/Line/victoria/Status'); console.log('proxy path still routed:', r.status !== 404 ? 'yes' : 'no');
