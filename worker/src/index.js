// LastCall TfL proxy (Cloudflare Worker).
// - Keeps the TfL app_key server-side (secret TFL_APP_KEY), raising the limit from the anonymous tier.
// - Allows only the read-only TfL endpoints LastCall uses.
// - Edge-caches responses briefly so many users share one upstream request.
const ALLOWED = [/^\/StopPoint\/Search\//, /^\/StopPoint$/, /^\/StopPoint\/[^/]+\/Arrivals$/, /^\/Journey\/JourneyResults\//, /^\/Line\/[^/]+\/Status$/];
const TTL = (path) => (path.startsWith('/StopPoint/Search') ? 3600 : path === '/StopPoint' ? 600 : path.includes('/Arrivals') ? 20 : path.startsWith('/Line') ? 45 : 30);

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    const allowOrigin = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const cors = {
      'Access-Control-Allow-Origin': allowOrigin.length === 0 ? '*' : allowOrigin.includes(origin) ? origin : allowOrigin[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Accept', Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
    if (!ALLOWED.some((r) => r.test(url.pathname))) return new Response('Not found', { status: 404, headers: cors });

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
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
};
