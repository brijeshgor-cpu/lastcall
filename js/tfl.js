// TfL Unified API adapter. The only module that knows TfL URLs and parameter names.
import { CONFIG } from './config.js';
import { tflDate, tflTime } from './time.js';

let fetchImpl = (...a) => fetch(...a);
export function setFetch(fn) { fetchImpl = fn; }

export class TflError extends Error {
  constructor(kind, message, status) { super(message); this.kind = kind; this.status = status; }
}

// ---- tiny concurrency limiter + memory cache ----
let active = 0; const queue = [];
function limit(fn) {
  return new Promise((resolve, reject) => {
    const run = () => { active++; fn().then(resolve, reject).finally(() => { active--; queue.shift()?.(); }); };
    active < CONFIG.maxConcurrent ? run() : queue.push(run);
  });
}
const cache = new Map();
export function clearCache() { cache.clear(); }
export const stats = { requests: 0, lastOkAt: 0, lastError: null };

async function get(path, params = {}, ttlMs = 0) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null));
  const url = `${CONFIG.apiBase}${path}${qs.toString() ? `?${qs}` : ''}`;
  const hit = ttlMs && cache.get(url);
  if (hit && Date.now() - hit.at < ttlMs) return hit.data;

  // One retry for timeouts, dropped connections and TfL server errors (5xx). Never for 4xx or 429.
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try { return await limit(() => once(url, ttlMs)); }
    catch (e) {
      lastErr = e;
      const retryable = e.kind === 'timeout' || e.kind === 'network' || (e.kind === 'http' && e.status >= 500);
      if (!retryable || attempt === 1) break;
      await new Promise((res) => setTimeout(res, 600));
    }
  }
  throw lastErr;
}

async function once(url, ttlMs) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new TflError('offline', 'You appear to be offline.');
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, CONFIG.requestTimeoutMs);
  let res;
  stats.requests++;
  try { res = await fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } }); }
  catch (e) {
    stats.lastError = timedOut ? 'timeout' : 'network';
    throw timedOut ? new TflError('timeout', 'TfL is responding slowly.') : new TflError('network', 'Could not reach the transport data service.');
  }
  finally { clearTimeout(timer); }
  if (res.status === 429) { stats.lastError = 'rate'; throw new TflError('rate', 'TfL rate limit reached. Try again in a minute.', 429); }
  // Journey Planner answers 300 Multiple Choices with a disambiguation body; treat it as data.
  if (!res.ok && res.status !== 300) {
    let msg = `TfL returned ${res.status}`;
    try { const b = await res.json(); if (b?.message) msg = b.message; } catch { /* ignore */ }
    stats.lastError = 'http';
    throw new TflError(res.status === 404 ? 'notfound' : 'http', msg, res.status);
  }
  const data = await res.json();
  stats.lastOkAt = Date.now(); stats.lastError = null;
  if (ttlMs) cache.set(url, { at: Date.now(), data });
  return data;
}

const enc = encodeURIComponent;
// Bounding box of the TfL fare-zone network (zones 1–9, incl. Watford, Chesham/Amersham, Epping, Shenfield).
export const LONDON_BOX = { minLat: 51.25, maxLat: 51.75, minLon: -0.62, maxLon: 0.36 };
export const inLondonArea = (lat, lon) => lat >= LONDON_BOX.minLat && lat <= LONDON_BOX.maxLat && lon >= LONDON_BOX.minLon && lon <= LONDON_BOX.maxLon;
const STATION_TYPES = 'NaptanMetroStation,NaptanRailStation';

/** Station autocomplete. Restricted to TfL's London data area by the API itself. */
export async function searchStations(query, modes = CONFIG.railModes) {
  const data = await get(`/StopPoint/Search/${enc(query)}`, { modes: modes.join(','), maxResults: 10, includeHubs: true }, 3_600_000);
  // TfL search is not strictly London (e.g. "Filton Abbey Wood", Bristol). Keep zoned stations or ones in the London area.
  return (data.matches || []).filter((m) => m.zone || inLondonArea(m.lat, m.lon)).map((m) => ({
    id: m.id, icsId: m.icsId || m.id, name: m.name, modes: m.modes || [], zone: m.zone || '', lat: m.lat, lon: m.lon,
  }));
}

/** Stations near a point (straight-line radius only; walking is routed separately). */
export async function nearbyStations(lat, lon, radius, modes = CONFIG.railModes) {
  const data = await get('/StopPoint', {
    lat: lat.toFixed(5), lon: lon.toFixed(5), stopTypes: STATION_TYPES, radius: Math.round(radius),
    modes: modes.join(','), useStopPointHierarchy: true, returnLines: true,
  }, 600_000);
  const seen = new Set(); const out = [];
  for (const s of data.stopPoints || []) {
    const key = s.hubNaptanCode || s.icsCode || s.naptanId;
    if (seen.has(key)) continue; seen.add(key);
    out.push({
      id: s.naptanId, icsId: s.icsCode || s.naptanId, hub: s.hubNaptanCode || null, name: s.commonName,
      modes: s.modes || [], lat: s.lat, lon: s.lon, straightLineM: s.distance,
      lines: (s.lines || []).map((l) => l.id),
    });
  }
  return out;
}

/**
 * Journey Planner. `from`/`to` may be "lat,lon", an ICS code or a NaPTAN id.
 * Returns the raw TfL body (journeys, lines, searchCriteria, disambiguation…).
 */
export async function journeys(from, to, atEpoch, opts = {}) {
  const params = {
    date: tflDate(atEpoch), time: tflTime(atEpoch), timeIs: opts.timeIs || 'Departing',
    mode: (opts.modes || [...CONFIG.railModes, 'walking']).join(','),
    journeyPreference: opts.journeyPreference || 'LeastTime',
    walkingSpeed: opts.walkingSpeed || 'Average',
    accessibilityPreference: opts.stepFree ? 'StepFreeToPlatform' : undefined,
    maxWalkingMinutes: opts.maxWalkingMinutes,
    nationalSearch: false,
    routeBetweenEntrances: true,
    useRealTimeLiveArrivals: true,
    alternativeWalking: false,
  };
  return get(`/Journey/JourneyResults/${enc(from)}/to/${enc(to)}`, params, opts.cacheMs ?? 30_000);
}

/** Pedestrian route (TfL's own walking router, follows streets and station entrances). */
export async function walkRoute(fromLatLon, toId, atEpoch, walkingSpeed) {
  const data = await journeys(fromLatLon, toId, atEpoch, { modes: ['walking'], walkingSpeed, cacheMs: 600_000 });
  const j = (data.journeys || [])[0];
  if (!j) return null;
  const legs = j.legs || [];
  return {
    durationMin: j.duration,
    distanceM: legs.reduce((a, l) => a + (l.distance || 0), 0),
    steps: legs.flatMap((l) => l.instruction?.steps || []).map((st) => `${st.descriptionHeading || ''} ${st.description || ''}`.trim()).filter(Boolean),
    entrance: legs.at(-1)?.arrivalPoint?.commonName || null,
  };
}

/** Free-text place → candidate locations (venues, addresses, postcodes) via planner disambiguation. */
export async function findPlaces(text) {
  const data = await get(`/Journey/JourneyResults/${enc(text)}/to/940GZZLUOXC`, { nationalSearch: false }, 600_000);
  const opts = data.fromLocationDisambiguation?.disambiguationOptions || [];
  const out = opts.map((o) => {
    const full = o.place?.commonName || o.parameterValue || '';
    // TfL prefixes many places with their borough: "Royal Borough of Kensington and Chelsea, Citadines South Kensington".
    const parts = full.split(', ');
    const area = parts.length > 1 ? parts[0] : '';
    const modes = o.place?.modes || [];
    const rail = modes.filter((m) => RAIL_MODES.includes(m));
    const kind = o.place?.placeType !== 'StopPoint' ? 'place' : rail.length ? 'rail' : modes.includes('bus') ? 'bus' : 'stop';
    return { name: full, title: parts.length > 1 ? parts.slice(1).join(', ') : full, area, lat: o.place?.lat, lon: o.place?.lon, kind, modes: rail, type: kind === 'bus' ? 'Bus stop' : placeKind(o.place?.placeType), quality: o.matchQuality };
  }).filter((p) => Number.isFinite(p.lat));
  // Train stations first (TfL often lists hotels and bus stops above the station you meant); otherwise keep TfL's order.
  return out.map((p, i) => [p, i]).sort((a, b) => (b[0].kind === 'rail') - (a[0].kind === 'rail') || a[1] - b[1]).map(([p]) => p).slice(0, 8);
}

const RAIL_MODES = ['tube', 'overground', 'elizabeth-line', 'dlr', 'tram', 'national-rail'];
function placeKind(t) {
  return ({ StopPoint: 'Station or stop', PointOfInterest: 'Place', Address: 'Address', Postcode: 'Postcode', Street: 'Street', Locality: 'Area' })[t] || '';
}

/** Line status for a set of line ids (includes planned closures and suspensions). */
export async function lineStatus(lineIds) {
  if (!lineIds.length) return [];
  return get(`/Line/${lineIds.map(enc).join(',')}/Status`, { detail: false }, 45_000);
}

/** Live predictions at a stop (Underground, DLR, Overground, Elizabeth line, trams). */
export async function arrivals(naptanId) {
  return get(`/StopPoint/${enc(naptanId)}/Arrivals`, {}, 20_000);
}

export function isRateOrNetwork(e) { return e instanceof TflError && ['rate', 'network', 'offline'].includes(e.kind); }
