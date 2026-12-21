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
  homes: [],        // up to 3 home stations: [{ station, doorMin }] (doorMin = walk from the station to your door)
  onboarded: false, // first-run setup done (or skipped)
  homeOffered: true, // existing users get one offer to make their most recent place Home
};
let state = load();
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    const stored = JSON.parse(raw || '{}');
    // v1.9: first-run setup is for new installs only. Anyone with saved settings has used the app already.
    if (raw && !('onboarded' in stored)) { stored.onboarded = true; stored.homeOffered = false; }
    // v1.4: in-app alerts became the default. Installs from before then saved the old default (off).
    if (!('pushAuto' in stored)) stored.notifications = true;
    // v1.5: walking limit moved from metres to minutes (at a normal 80 m/min pace), snapped to the options.
    if (stored.maxWalkM != null && stored.maxWalkMin == null) {
      const m = stored.maxWalkM / 80;
      stored.maxWalkMin = [5, 10, 15, 20, 30].reduce((a, b) => (Math.abs(b - m) < Math.abs(a - m) ? b : a));
      delete stored.maxWalkM;
    }
    // v1.11: Home can be several stations. Older installs had one saved "Home".
    if (!Array.isArray(stored.homes)) { const h = (stored.saved || []).find((x) => x.label === 'Home'); stored.homes = h ? [{ station: h.station, doorMin: 0 }] : []; }
    // v1.13: named saved places (Work, Family…) left Settings. Keep them reachable as recent places.
    const named = (stored.saved || []).filter((x) => x.label !== 'Home');
    if (named.length) {
      const rec = stored.recent || [];
      stored.recent = [...rec, ...named.map((x) => x.station).filter((st) => !rec.some((r) => r.icsId === st.icsId))].slice(0, 8);
      stored.saved = (stored.saved || []).filter((x) => x.label === 'Home');
    }
    // v1.12: walk-to-door times were removed; plans compare arrival at the station.
    stored.homes = stored.homes.map((h) => ({ ...h, doorMin: 0 }));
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
  if (label === 'Home') { setHome(station); return; }
  let saved = state.saved.filter((s) => s.label !== label);
  if (makeDefault) saved = saved.map((s) => ({ ...s, isDefault: false }));
  saved.push({ label, station, isDefault: !!makeDefault || saved.length === 0, ...extra });
  state.saved = saved; save();
}
export function removeRecent(icsId) { state.recent = state.recent.filter((s) => s.icsId !== icsId); save(); }
export function clearRecents() { state.recent = []; save(); }
export const MAX_HOMES = 3;
export function homeStation() { return state.homes[0]?.station || state.saved.find((s) => s.isDefault)?.station || null; }
export const homes = () => state.homes;
export const isHome = (icsId) => state.homes.some((h) => h.station.icsId === icsId);
/** Replace the home stations (the first is the main one, kept as the saved "Home" destination). */
export function setHomes(list) {
  const seen = new Set();
  state.homes = list.filter((h) => h?.station && !seen.has(h.station.icsId) && seen.add(h.station.icsId)).slice(0, MAX_HOMES)
    .map((h) => ({ station: h.station, doorMin: Math.max(0, Math.min(60, Math.round(h.doorMin || 0))) }));
  let saved = state.saved.filter((x) => x.label !== 'Home');
  if (state.homes[0]) { saved = saved.map((x) => ({ ...x, isDefault: false })); saved.push({ label: 'Home', station: state.homes[0].station, isDefault: true }); }
  state.saved = saved; save();
}
/** Make a station your only home (or the main one, keeping the others). */
export function setHome(station) { setHomes([{ station, doorMin: state.homes.find((h) => h.station.icsId === station.icsId)?.doorMin || 0 }, ...state.homes.filter((h) => h.station.icsId !== station.icsId)]); }
export function addHome(station) { if (!isHome(station.icsId)) setHomes([...state.homes, { station, doorMin: 0 }]); }
export function removeDestination(label) { if (label === 'Home') { setHomes([]); return; } state.saved = state.saved.filter((s) => s.label !== label); save(); }

/** Preferences effective for a destination (a saved destination may override buffer/pace/step-free). */
export function effectivePrefs(dest) {
  const s = state.saved.find((d) => d.station.icsId === dest?.icsId) || {};
  return { ...state, bufferMin: s.bufferMin ?? state.bufferMin, pace: s.pace ?? state.pace, stepFree: s.stepFree ?? state.stepFree };
}

// Saved plans for poor or no signal (always shown labelled "Saved", never as live).
// One per destination, the 6 most recent. Each is still checked against the clock before use.
const PLANS = 'lc.plans';
const readPlans = () => { try { return JSON.parse(localStorage.getItem(PLANS) || '[]'); } catch { return []; } };
export function cacheResult(r) {
  const entry = { ...r, savedAt: Date.now() };
  const list = [entry, ...readPlans().filter((p) => p.dest?.icsId !== r.dest?.icsId)].slice(0, 6);
  try { localStorage.setItem(PLANS, JSON.stringify(list)); } catch { try { localStorage.setItem(PLANS, JSON.stringify([entry])); } catch { /* storage full */ } }
}
/** The saved plan for a destination (or the most recent one), if its journey can still be made. */
export function cachedResult(icsId = null, now = Date.now()) {
  const list = readPlans();
  const p = icsId ? list.find((x) => x.dest?.icsId === icsId) : list[0];
  const j = p?.result?.primary;
  if (!j || !(j.deadline?.latestPhysical > now)) return null;
  return p;
}
export function cacheStatus(st) { try { localStorage.setItem('lc.status', JSON.stringify(st)); } catch { /* ignore */ } }
export function cachedStatus() { try { return JSON.parse(localStorage.getItem('lc.status') || 'null'); } catch { return null; } }
