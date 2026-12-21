// User preferences and saved destinations (localStorage only; nothing leaves the device).
const KEY = 'lc.prefs.v1';
export const DEFAULTS = {
  bufferMin: 10, pace: 'normal', maxWalkMin: 20, maxChanges: 3, stepFree: false,
  eventMode: false, eventAllowanceMin: 15, includeNightBus: true, theme: 'auto',
  reminders: [15, 5, 0], notifications: true, pushEnabled: false,
  pushAuto: true,   // turn background alerts on at the first Find tap; false once the user turns them off
  favLines: [],     // TfL line ids pinned to the home-screen status section
  saved: [],        // [{ label, station: {id, icsId, name, modes, zone}, bufferMin?, pace?, stepFree? , isDefault }]
  recent: [],       // last 5 stations
};
let state = load();
function load() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || '{}');
    // v1.4: in-app alerts became the default. Installs from before then saved the old default (off).
    if (!('pushAuto' in stored)) stored.notifications = true;
    // v1.5: walking limit moved from metres to minutes (at a normal 80 m/min pace), snapped to the options.
    if (stored.maxWalkM != null && stored.maxWalkMin == null) {
      const m = stored.maxWalkM / 80;
      stored.maxWalkMin = [5, 10, 15, 20, 30].reduce((a, b) => (Math.abs(b - m) < Math.abs(a - m) ? b : a));
      delete stored.maxWalkM;
    }
    return { ...DEFAULTS, ...stored };
  } catch { return { ...DEFAULTS }; }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full / private */ } }

export const prefs = () => state;
export function setPref(k, v) { state = { ...state, [k]: v }; save(); return state; }

export function defaultDestination() { return state.saved.find((s) => s.isDefault) || null; }
export function addRecent(station) {
  state.recent = [station, ...state.recent.filter((s) => s.icsId !== station.icsId)].slice(0, 5); save();
}
export function saveDestination(label, station, makeDefault, extra = {}) {
  let saved = state.saved.filter((s) => s.label !== label);
  if (makeDefault) saved = saved.map((s) => ({ ...s, isDefault: false }));
  saved.push({ label, station, isDefault: !!makeDefault || saved.length === 0, ...extra });
  state.saved = saved; save();
}
export function removeDestination(label) { state.saved = state.saved.filter((s) => s.label !== label); save(); }

/** Preferences effective for a destination (a saved destination may override buffer/pace/step-free). */
export function effectivePrefs(dest) {
  const s = state.saved.find((d) => d.station.icsId === dest?.icsId) || {};
  return { ...state, bufferMin: s.bufferMin ?? state.bufferMin, pace: s.pace ?? state.pace, stepFree: s.stepFree ?? state.stepFree };
}

// Last result cache for offline display (always shown labelled as cached).
export function cacheResult(r) { try { localStorage.setItem('lc.last', JSON.stringify(r)); } catch { /* ignore */ } }
export function cachedResult() { try { return JSON.parse(localStorage.getItem('lc.last') || 'null'); } catch { return null; } }
