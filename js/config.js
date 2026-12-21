// Runtime configuration. The default calls the TfL Unified API directly and anonymously
// (TfL serves CORS headers). For production, deploy worker/ and point apiBase at it so the
// app_key stays server-side and responses are edge-cached.
const override = (typeof window !== 'undefined' && window.LASTCALL_CONFIG) || {};
let stored = {};
try { stored = JSON.parse(localStorage.getItem('lc.config') || '{}'); } catch { /* node / private mode */ }

export const CONFIG = {
  apiBase: stored.apiBase || override.apiBase || 'https://lastcall-tfl.fc27-fpl.workers.dev', // LastCall Worker (TfL key held server-side)
  requestTimeoutMs: 25_000,  // TfL's planner can take 10–20 s on late-night searches
  maxConcurrent: 4,
  // Rail networks used for the primary last-train calculation (TfL mode ids).
  railModes: ['tube', 'overground', 'elizabeth-line', 'dlr', 'tram', 'national-rail'],
  busModes: ['bus'],
  // Last-train search
  serviceGapMin: 90,          // a probe with nothing departing within this window counts as "no service"
  searchResolutionMin: 8,     // binary search stops once the bracket is this narrow
  refineSteps: 4,             // "later" steps after the bracket is found
  overnightProbeBeforeEndMin: 40, // probe at service-night end minus this to detect continuous night service
  minConnectionMin: 0,        // TfL's interChangeDuration is already a minimum; negative spare = impossible
  maxConnectionWaitMin: 75,  // longer waits mean the connecting service has finished for the night        // connections tighter than this (after interchange walking) are rejected
  similarDeadlineMin: 3,      // deadlines this close are tie-broken by changes / walking / reliability
  maxAltStations: 3,
  // Monitoring
  statusPollMs: 60_000,
  replanPollMs: 180_000,
  staleAfterMs: 5 * 60_000,
};

export function setApiBase(url) {
  CONFIG.apiBase = url || 'https://api.tfl.gov.uk';
  try { localStorage.setItem('lc.config', JSON.stringify({ apiBase: url || undefined })); } catch { /* ignore */ }
}
